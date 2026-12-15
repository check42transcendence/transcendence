
import type {
  Proposal,
  SharedProposal,
} from '@tripcollab/shared';
import type { Prisma } from '../generated/prisma/client.js';

export type ProposalRecord = {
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

// Build the shared Proposal without any recipient-specific data.
export function toSharedProposal(
  proposal: ProposalRecord,
  participantCount: number,
): SharedProposal {
  const agreeCount = proposal.votes.filter(
    (vote) => vote.decision === 'AGREE',
  ).length;

  const rejectCount = proposal.votes.filter(
    (vote) => vote.decision === 'REJECT',
  ).length;

  const requiredAgreeCount =
    Math.floor(participantCount / 2) + 1;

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
      pendingCount:
        participantCount - agreeCount - rejectCount,
      participantCount,
      requiredAgreeCount,
      canAdopt:
        proposal.status === 'PENDING' &&
        agreeCount >= requiredAgreeCount,
    },
  };
}

// Add the current user's personal decision for REST responses.
export function toProposalResponse(
  proposal: ProposalRecord,
  participantCount: number,
  userId: string,
): Proposal {
  const currentUserVote = proposal.votes.find(
    (vote) => vote.userId === userId,
  );

  return {
    ...toSharedProposal(proposal, participantCount),
    currentUserDecision: currentUserVote?.decision ?? null,
  };
}

// Remove personal data before broadcasting a REST result.
export function publicProposal(
  proposal: Proposal,
): SharedProposal {
  return {
    id: proposal.id,
    tripId: proposal.tripId,
    title: proposal.title,
    description: proposal.description,
    status: proposal.status,
    createdBy: proposal.createdBy,
    createdAt: proposal.createdAt,
    voteSummary: proposal.voteSummary,
  };
}

// Read the reopened Proposal within the deletion transaction.
export async function readSharedProposal(
  tx: Prisma.TransactionClient,
  tripId: string,
  proposalId: string,
): Promise<SharedProposal> {
  const proposal = await tx.proposal.findFirstOrThrow({
    where: { id: proposalId, tripId },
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
              some: { tripId },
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
    where: { tripId },
  });

  return toSharedProposal(proposal, participantCount);
}
