
import {
  Injectable,
  Inject,
  NotFoundException,
  ConflictException,
  BadRequestException
} from '@nestjs/common';

import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../database/prisma.service.js';
import { CreateProposalDto } from './dto/create-proposal.dto.js';
import { VoteProposalDto } from './dto/vote-proposal.dto.js';
import { AdoptProposalDto } from './dto/adopt-proposal.dto.js';

type ProposalRecord = {
  id: string;
  tripId: string;
  title: string;
  description: string | null;
  status: 'PENDING' | 'ACCEPTED';
  createdAt: Date;
  creator: {
    id: string;
    username: string;
  };
  votes: {
    userId: string;
    decision: 'AGREE' | 'REJECT';
  }[];
};

type AdoptionIds = {
  userId: string;
  tripId: string;
  proposalId: string;
};

type AdoptedActivityRecord = Prisma.ActivityGetPayload<{
  include: {
    creator: { select: { id: true; username: true } };
    editor: { select: { id: true; username: true } };
  };
}>;

@Injectable()
export class ProposalsService {
  constructor(
    @Inject(PrismaService)
    private readonly prisma: PrismaService,
  ) {}

  private tripNotFound(): never {
    throw new NotFoundException({
      error: {
        code: 'TRIP_NOT_FOUND',
        message: 'Trip not found',
        details: {},
      },
    });
  }

  // Check membership within the current transaction.
  private async requireTripMember(
    tx: Prisma.TransactionClient,
    userId: string,
    tripId: string,
  ): Promise<void> {
    const membership = await tx.tripMember.findUnique({
      where: {
        tripId_userId: {
          tripId: tripId,
          userId: userId,
        },
      },
      select: {
        id: true,
      },
    });

    if (!membership) {
      this.tripNotFound();
    }
  }

// Protect the Trip from deletion while creating a Proposal.
private async lockTrip(
  tx: Prisma.TransactionClient,
  tripId: string,
): Promise<void> {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT id
    FROM "trip"
    WHERE id = ${tripId}::uuid
    FOR KEY SHARE
  `;

  if (rows.length === 0) {
    this.tripNotFound();
  }
}
  // Lock membership against concurrent deletion during creation.
  private async lockTripMember(
    tx: Prisma.TransactionClient,
    userId: string,
    tripId: string,
  ): Promise<void> {
    const rows = await tx.$queryRaw<{ id: string }[]>`
      SELECT id
      FROM trip_member
      WHERE trip_id = ${tripId}::uuid
        AND user_id = ${userId}::uuid
      FOR UPDATE
    `;

    if (rows.length === 0) {
      this.tripNotFound();
    }
  }

  private toResponse(
    proposal: ProposalRecord,
    participantCount: number,
    userId: string,
  ) {
    const agreeCount = proposal.votes.filter(
      (vote) => vote.decision === 'AGREE',
    ).length;

    const rejectCount = proposal.votes.filter(
      (vote) => vote.decision === 'REJECT',
    ).length;

    const requiredAgreeCount = Math.floor(participantCount / 2) + 1;

    const currentUserVote = proposal.votes.find(
      (vote) => vote.userId === userId,
    );

    return {
      id: proposal.id,
      tripId: proposal.tripId,
      title: proposal.title,
      description: proposal.description,
      status: proposal.status,
      createdBy: {
        id: proposal.creator.id,
        username: proposal.creator.username,
      },
      createdAt: proposal.createdAt.toISOString(),
      voteSummary: {
        agreeCount,
        rejectCount,
        pendingCount: participantCount - agreeCount - rejectCount,
        participantCount,
        requiredAgreeCount,
        canAdopt:
          proposal.status === 'PENDING' &&
          agreeCount >= requiredAgreeCount,
      },
      currentUserDecision: currentUserVote?.decision ?? null,
    };
  }

  // Create a Proposal while holding the creator's membership lock.
  async create(
    userId: string,
    tripId: string,
    input: CreateProposalDto,
  ) {
    return this.prisma.$transaction(async (tx) => {
 	 // Always lock the parent Trip before its Membership.
  	await this.lockTrip(tx, tripId);
 	await this.lockTripMember(tx, userId, tripId);

      const proposal = await tx.proposal.create({
        data: {
          tripId: tripId,
          title: input.title,
          description: input.description ?? null,
          createdBy: userId,
        },
        include: {
          creator: {
            select: {
              id: true,
              username: true,
            },
          },
          votes: {
            select: {
              userId: true,
              decision: true,
            },
          },
        },
      });

      const participantCount = await tx.tripMember.count({
        where: {
          tripId: tripId,
        },
      });

      return {
        proposal: this.toResponse(proposal, participantCount, userId),
      };
    });
  }
  
  // Create or change one vote while preserving Trip/Proposal lock order.
  async vote(
    userId: string,
    tripId: string,
    proposalId: string,
    input: VoteProposalDto,
  ) {
    return this.prisma.$transaction(async (tx) => {
      // 1. Lock the parent Trip first.
      const lockedTrips = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id
        FROM "trip"
        WHERE id = ${tripId}::uuid
        FOR UPDATE
      `;

      if (lockedTrips.length === 0) {
        this.tripNotFound();
      }

      // 2. Verify current Trip membership.
      await this.requireTripMember(tx, userId, tripId);

      // 3. Lock the Proposal, scoped to the requested Trip.
      const lockedProposals = await tx.$queryRaw<
        Array<{ id: string; status: string }>
      >`
        SELECT id, status
        FROM "proposal"
        WHERE id = ${proposalId}::uuid
          AND trip_id = ${tripId}::uuid
        FOR UPDATE
      `;

      if (lockedProposals.length === 0) {
        throw new NotFoundException({
          error: {
            code: 'PROPOSAL_NOT_FOUND',
            message: 'Proposal not found',
            details: {},
          },
        });
      }

      // 4. Votes can be changed only while the Proposal is PENDING.
      if (lockedProposals[0].status !== 'PENDING') {
        throw new ConflictException({
          error: {
            code: 'PROPOSAL_VOTING_CLOSED',
            message: 'Proposal voting is closed',
            details: {},
          },
        });
      }

      // 5. Insert a first vote or update the existing vote.
      await tx.proposalVote.upsert({
        where: {
          proposalId_userId: {
            proposalId,
            userId,
          },
        },
        create: {
          proposalId,
          userId,
          decision: input.decision,
        },
        update: {
          decision: input.decision,
          votedAt: new Date(),
        },
      });

      // 6. Read the updated Proposal with votes from current members.
      const proposal = await tx.proposal.findUniqueOrThrow({
        where: {
          id: proposalId,
        },
        include: {
          creator: {
            select: {
              id: true,
              username: true,
            },
          },
          votes: {
            where: {
              user: {
                memberships: {
                  some: {
                    tripId,
                  },
                },
              },
            },
            select: {
              userId: true,
              decision: true,
            },
          },
        },
      });

      // 7. Count current Trip participants.
      const participantCount = await tx.tripMember.count({
        where: {
          tripId,
        },
      });

      // 8. Reuse the existing canonical response and majority calculation.
      return {
        proposal: this.toResponse(
          proposal,
          participantCount,
          userId,
        ),
      };
    });
  }

  // Serialize Adoption with membership and voting mutations.
  private async lockAdoptionTrip(
    tx: Prisma.TransactionClient,
    tripId: string,
  ): Promise<void> {
    const rows = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM "trip"
      WHERE id = ${tripId}::uuid
      FOR UPDATE
    `;

    if (rows.length === 0) {
      this.tripNotFound();
    }
  }

  // Lock only the Proposal belonging to this Trip.
  private async lockAdoptionProposal(
    tx: Prisma.TransactionClient,
    tripId: string,
    proposalId: string,
  ): Promise<string | null> {
    const rows = await tx.$queryRaw<Array<{ status: string }>>`
      SELECT status FROM "proposal"
      WHERE id = ${proposalId}::uuid
        AND trip_id = ${tripId}::uuid
      FOR UPDATE
    `;

    return rows[0]?.status ?? null;
  }

  private adoptionConflict(
    code: string,
    message: string,
  ): never {
    throw new ConflictException({
      error: {
        code,
        message,
        details: {},
      },
    });
  }


  // Read votes belonging only to current Trip members.
  private async adoptionSnapshot(
    tx: Prisma.TransactionClient,
    tripId: string,
    proposalId: string,
  ) {
    const proposal = await tx.proposal.findUniqueOrThrow({
      where: { id: proposalId },
      include: {
        creator: {
          select: { id: true, username: true },
        },
        votes: {
          where: {
            user: {
              memberships: { some: { tripId } },
            },
          },
          select: { userId: true, decision: true },
        },
      },
    });

    const participantCount = await tx.tripMember.count({
      where: { tripId },
    });

    return { proposal, participantCount };
  }

  // Validate the Day and local time range before writing.
  private async validateAdoptionSchedule(
    tx: Prisma.TransactionClient,
    tripId: string,
    input: AdoptProposalDto,
  ): Promise<void> {
    const day = await tx.itineraryDay.findFirst({
      where: { id: input.itineraryDayId, tripId },
      select: { id: true },
    });

    if (!day) {
      throw new BadRequestException({
        error: {
          code: 'ACTIVITY_DAY_INVALID',
          message: 'Itinerary day is not available',
          details: {},
        },
      });
    }

    if (input.endTime && input.endTime < input.startTime) {
      throw new BadRequestException({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'End time precedes start time',
          details: {},
        },
      });
    }
  }

  // Convert a local HH:mm value into a Prisma Date object.
  private toDatabaseTime(value: string): Date {
    return new Date(`1970-01-01T${value}:00.000Z`);
  }

  // Create the Activity in the caller's transaction.
  private async createAdoptedActivity(
    tx: Prisma.TransactionClient,
    ids: AdoptionIds,
    input: AdoptProposalDto,
  ) {
    return tx.activity.create({
      data: {
        tripId: ids.tripId,
        itineraryDayId: input.itineraryDayId,
        proposalId: ids.proposalId,
        title: input.title,
        startTime: this.toDatabaseTime(input.startTime),
        endTime: input.endTime
          ? this.toDatabaseTime(input.endTime)
          : null,
        location: input.location?.trim() || null,
        description: input.description?.trim() || null,
        createdBy: ids.userId,
        updatedBy: ids.userId,
      },
      include: {
        creator: { select: { id: true, username: true } },
        editor: { select: { id: true, username: true } },
      },
    });
  }

  // Convert Prisma Activity into the public REST shape.
  private toAdoptedActivity(activity: AdoptedActivityRecord) {
    return {
      id: activity.id,
      tripId: activity.tripId,
      itineraryDayId: activity.itineraryDayId,
      proposalId: activity.proposalId,
      title: activity.title,
      startTime: activity.startTime.toISOString().slice(11, 16),
      endTime: activity.endTime
        ? activity.endTime.toISOString().slice(11, 16)
        : null,
      location: activity.location,
      description: activity.description,
      version: activity.version,
      createdBy: activity.creator,
      updatedBy: activity.editor,
      createdAt: activity.createdAt.toISOString(),
      updatedAt: activity.updatedAt.toISOString(),
    };
  }

  // Adopt only after checking the current locked database state.
  async adopt(
    userId: string,
    tripId: string,
    proposalId: string,
    input: AdoptProposalDto,
  ) {
    return this.prisma.$transaction(async (tx) => {
      // One lock order for Vote, Membership, and Adoption.
      await this.lockAdoptionTrip(tx, tripId);
      const status = await this.lockAdoptionProposal(
        tx, tripId, proposalId,
      );
      await this.requireTripMember(tx, userId, tripId);

      if (status === null) {
        throw new NotFoundException({
          error: {
            code: 'PROPOSAL_NOT_FOUND',
            message: 'Proposal not found',
            details: {},
          },
        });
      }

      if (status !== 'PENDING') {
        this.adoptionConflict(
          'PROPOSAL_ALREADY_ACCEPTED',
          'Proposal already accepted',
        );
      }

      // Never trust the previously displayed majority.
      const snapshot = await this.adoptionSnapshot(
        tx, tripId, proposalId,
      );
      const current = this.toResponse(
        snapshot.proposal, snapshot.participantCount, userId,
      );

      if (!current.voteSummary.canAdopt) {
        this.adoptionConflict(
          'PROPOSAL_MAJORITY_LOST',
          'Proposal majority was lost',
        );
      }

      await this.validateAdoptionSchedule(tx, tripId, input);

      // Both writes use the same transaction client.
      const activity = await this.createAdoptedActivity(
        tx, { userId, tripId, proposalId }, input,
      );
      const updated = await tx.proposal.update({
        where: { id: proposalId },
        data: { status: 'ACCEPTED' },
      });

      return {
        proposal: this.toResponse(
          { ...snapshot.proposal, status: updated.status },
          snapshot.participantCount,
          userId,
        ),
        activity: this.toAdoptedActivity(activity),
      };
    }, {
      maxWait: 10000,
      timeout: 15000,
      isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
    });
  }

  // Read the list using one consistent database snapshot.
  async findAll(userId: string, tripId: string) {
    return this.prisma.$transaction(
      async (tx) => {
        await this.requireTripMember(tx, userId, tripId);

        const proposals = await tx.proposal.findMany({
          where: {
            tripId: tripId,
          },
          orderBy: [
            { createdAt: 'desc' },
            { id: 'desc' },
          ],
          include: {
            creator: {
              select: {
                id: true,
                username: true,
              },
            },
            votes: {
              where: {
                user: {
                  memberships: {
                    some: {
                      tripId: tripId,
                    },
                  },
                },
              },
              select: {
                userId: true,
                decision: true,
              },
            },
          },
        });

        const participantCount = await tx.tripMember.count({
          where: {
            tripId: tripId,
          },
        });

        return {
          proposals: proposals.map((proposal) =>
            this.toResponse(proposal, participantCount, userId),
          ),
        };
      },
      {
        isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead,
      },
    );
  }

  // Read one Proposal from the same consistent snapshot.
  async findOne(
    userId: string,
    tripId: string,
    proposalId: string,
  ) {
    return this.prisma.$transaction(
      async (tx) => {
        await this.requireTripMember(tx, userId, tripId);

        const proposal = await tx.proposal.findFirst({
          where: {
            id: proposalId,
            tripId: tripId,
          },
          include: {
            creator: {
              select: {
                id: true,
                username: true,
              },
            },
            votes: {
              where: {
                user: {
                  memberships: {
                    some: {
                      tripId: tripId,
                    },
                  },
                },
              },
              select: {
                userId: true,
                decision: true,
              },
            },
          },
        });

        if (!proposal) {
          throw new NotFoundException({
            error: {
              code: 'PROPOSAL_NOT_FOUND',
              message: 'Proposal not found',
              details: {},
            },
          });
        }

        const participantCount = await tx.tripMember.count({
          where: {
            tripId: tripId,
          },
        });

        return {
          proposal: this.toResponse(proposal, participantCount, userId),
        };
      },
      {
        isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead,
      },
    );
  }
}
