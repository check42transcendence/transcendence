import { randomUUID } from 'node:crypto';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';

import { PrismaService } from '../../src/database/prisma.service.js';
import { ProposalsService } from '../../src/proposals/proposals.service.js';
import {
  closeTestDatabase,
  getTestDatabaseUrl,
  resetTestDatabase,
  testDatabase,
} from './test-database.js';

describe('ProposalsService database integration', () => {
  let prisma: PrismaService;
  let service: ProposalsService;
  const realtimeMock = {
    emitToTrip: vi.fn().mockResolvedValue(undefined),
  };
  let ownerId: string;
  let memberId: string;
  let outsiderId: string;
  let tripId: string;
  let otherTripId: string;

  const input = {
    title: 'Visit Louvre',
    description: 'Tuesday afternoon',
  };

  async function createUser(username: string) {
    return prisma.user.create({
      data: {
        email: `${username}@example.invalid`,
        username,
        passwordHash: 'test-placeholder',
      },
    });
  }

  async function createTrip(title: string) {
    return prisma.trip.create({
      data: {
        title,
        destination: 'Paris',
        startDate: new Date('2027-01-01T00:00:00.000Z'),
        endDate: new Date('2027-01-02T00:00:00.000Z'),
        createdBy: ownerId,
        members: {
          create: {
            userId: ownerId,
            role: 'OWNER',
          },
        },
      },
    });
  }

  // Create one Proposal with two AGREE votes and one valid Day.
  async function prepareAdoption() {
    const created = await service.create(ownerId, tripId, input);
    const proposalId = created.proposal.id;

    const day = await prisma.itineraryDay.create({
      data: {
        tripId,
        dayNumber: 1,
        date: new Date('2027-01-01T00:00:00.000Z'),
      },
    });

    await service.vote(ownerId, tripId, proposalId, {
      decision: 'AGREE',
    });
    await service.vote(memberId, tripId, proposalId, {
      decision: 'AGREE',
    });

    return { proposalId, dayId: day.id };
  }
  function adoptionInput(dayId: string) {
    return {
      itineraryDayId: dayId,
      title: 'Visit Louvre',
      startTime: '10:00',
      endTime: '12:00',
      location: 'Paris',
      description: 'Adopted proposal',
    };
  }
  beforeAll(async () => {
    vi.stubEnv('DATABASE_URL', getTestDatabaseUrl());

    prisma = new PrismaService();
    service = new ProposalsService(prisma, realtimeMock);

    await prisma.$connect();
  });

  beforeEach(async () => {
    realtimeMock.emitToTrip.mockReset();
    realtimeMock.emitToTrip.mockResolvedValue(undefined);
    await resetTestDatabase();

    ownerId = (await createUser('proposal-owner')).id;
    memberId = (await createUser('proposal-member')).id;
    outsiderId = (await createUser('proposal-outsider')).id;

    tripId = (await createTrip('Paris trip')).id;
    otherTripId = (await createTrip('Another trip')).id;

    await prisma.tripMember.create({
      data: {
        tripId,
        userId: memberId,
        role: 'MEMBER',
      },
    });
  });

  afterAll(async () => {
    try {
      await resetTestDatabase();
    } finally {
      try {
        await prisma.$disconnect();
        await closeTestDatabase();
      } finally {
        vi.unstubAllEnvs();
      }
    }
  });

  it('allows an OWNER to create a PENDING Proposal', async () => {
    const result = await service.create(ownerId, tripId, {
      title: 'Visit Louvre',
      description: null,
    });

    expect(result.proposal).toMatchObject({
      id: expect.any(String),
      tripId,
      title: 'Visit Louvre',
      description: null,
      status: 'PENDING',
      createdBy: {
        id: ownerId,
        username: 'proposal-owner',
      },
      createdAt: expect.any(String),
      voteSummary: {
        agreeCount: 0,
        rejectCount: 0,
        pendingCount: 2,
        participantCount: 2,
        requiredAgreeCount: 2,
        canAdopt: false,
      },
      currentUserDecision: null,
    });

    expect(await prisma.proposal.count({ where: { tripId } })).toBe(1);
  });

  it('allows a MEMBER to create a Proposal', async () => {
    const result = await service.create(memberId, tripId, input);

    expect(result.proposal).toMatchObject({
      title: input.title,
      description: input.description,
      status: 'PENDING',
      createdBy: {
        id: memberId,
        username: 'proposal-member',
      },
    });

    const saved = await prisma.proposal.findUniqueOrThrow({
      where: { id: result.proposal.id },
    });

    expect(saved.createdBy).toBe(memberId);
  });

  it('rejects creation by non-members and for missing Trips', async () => {
    for (const [userId, requestedTripId] of [
      [outsiderId, tripId],
      [ownerId, randomUUID()],
    ]) {
      await expect(
        service.create(userId, requestedTripId, input),
      ).rejects.toMatchObject({
        status: 404,
        response: {
          error: { code: 'TRIP_NOT_FOUND' },
        },
      });
    }

    expect(await prisma.proposal.count()).toBe(0);
  });

  it('avoids deadlock when Trip deletion races with Proposal creation', async () => {
    const client = await testDatabase.connect();
    let transactionOpen = false;
    let pendingCreate: Promise<unknown> | undefined;

    try {
      await client.query('BEGIN');
      transactionOpen = true;

      // Simulate deletion acquiring the parent Trip lock first.
      await client.query(
        'SELECT id FROM "trip" WHERE id = $1::uuid FOR UPDATE',
        [tripId],
      );

      // Start Proposal creation on another database connection.
      const creation = service.create(memberId, tripId, input);
      pendingCreate = creation;

      // Attach a rejection handler while the other transaction is held.
      void creation.catch(() => undefined);

      // Wait until creation is blocked trying to lock the Trip.
      let waitingForTrip = false;
      const deadline = Date.now() + 3000;

      while (Date.now() < deadline) {
        const result = await testDatabase.query(
          `SELECT pid
         FROM pg_stat_activity
         WHERE datname = current_database()
           AND pid <> pg_backend_pid()
           AND wait_event_type = 'Lock'
           AND query LIKE '%FOR KEY SHARE%'`,
        );

        if (result.rows.length > 0) {
          waitingForTrip = true;
          break;
        }

        await new Promise((resolve) => setTimeout(resolve, 25));
      }

      expect(waitingForTrip).toBe(true);

      // Deletion should proceed without waiting on a Membership lock
      // held by the Proposal creation request.
      await client.query('DELETE FROM "trip" WHERE id = $1::uuid', [tripId]);

      await client.query('COMMIT');
      transactionOpen = false;

      // After deletion, creation must fail without writing a Proposal.
      await expect(creation).rejects.toMatchObject({
        status: 404,
        response: {
          error: { code: 'TRIP_NOT_FOUND' },
        },
      });

      expect(
        await prisma.proposal.count({
          where: { tripId },
        }),
      ).toBe(0);
    } finally {
      if (transactionOpen) {
        await client.query('ROLLBACK');
      }

      client.release();

      if (pendingCreate) {
        await pendingCreate.catch(() => undefined);
      }
    }
  });

  it('rejects creation after membership has been removed', async () => {
    await prisma.tripMember.delete({
      where: {
        tripId_userId: {
          tripId,
          userId: memberId,
        },
      },
    });

    await expect(service.create(memberId, tripId, input)).rejects.toMatchObject(
      {
        status: 404,
        response: {
          error: { code: 'TRIP_NOT_FOUND' },
        },
      },
    );

    expect(await prisma.proposal.count()).toBe(0);
  });

  it('lists only the requested Trip Proposals in newest-first order', async () => {
    const oldProposal = await prisma.proposal.create({
      data: {
        tripId,
        createdBy: ownerId,
        title: 'Old proposal',
        createdAt: new Date('2027-01-01T10:00:00.000Z'),
      },
    });

    const newProposal = await prisma.proposal.create({
      data: {
        tripId,
        createdBy: ownerId,
        title: 'New proposal',
        createdAt: new Date('2027-01-02T10:00:00.000Z'),
      },
    });

    await prisma.proposal.create({
      data: {
        tripId: otherTripId,
        createdBy: ownerId,
        title: 'Other Trip proposal',
      },
    });

    const result = await service.findAll(memberId, tripId);

    expect(result.proposals.map((proposal) => proposal.id)).toEqual([
      newProposal.id,
      oldProposal.id,
    ]);

    expect(result.proposals[0].voteSummary.participantCount).toBe(2);
  });

  it('calculates votes using only current Trip members', async () => {
    const created = await service.create(ownerId, tripId, input);
    const proposalId = created.proposal.id;

    await prisma.proposalVote.createMany({
      data: [
        { proposalId, userId: ownerId, decision: 'AGREE' },
        { proposalId, userId: memberId, decision: 'REJECT' },
        { proposalId, userId: outsiderId, decision: 'AGREE' },
      ],
    });

    const result = await service.findOne(memberId, tripId, proposalId);

    expect(result.proposal.voteSummary).toEqual({
      agreeCount: 1,
      rejectCount: 1,
      pendingCount: 0,
      participantCount: 2,
      requiredAgreeCount: 2,
      canAdopt: false,
    });

    expect(result.proposal.currentUserDecision).toBe('REJECT');

    const ownerResult = await service.findOne(ownerId, tripId, proposalId);

    expect(ownerResult.proposal.currentUserDecision).toBe('AGREE');
  });

  it('calculates majority and prevents adoption of ACCEPTED Proposals', async () => {
    const created = await service.create(ownerId, tripId, input);
    const proposalId = created.proposal.id;

    await prisma.proposalVote.createMany({
      data: [
        { proposalId, userId: ownerId, decision: 'AGREE' },
        { proposalId, userId: memberId, decision: 'AGREE' },
      ],
    });

    const pending = await service.findOne(ownerId, tripId, proposalId);

    expect(pending.proposal.voteSummary.canAdopt).toBe(true);

    await prisma.proposal.update({
      where: { id: proposalId },
      data: { status: 'ACCEPTED' },
    });

    const accepted = await service.findOne(ownerId, tripId, proposalId);

    expect(accepted.proposal.status).toBe('ACCEPTED');
    expect(accepted.proposal.voteSummary.canAdopt).toBe(false);
  });

  it('rejects missing Proposals and cross-Trip Proposal IDs', async () => {
    const otherProposal = await prisma.proposal.create({
      data: {
        tripId: otherTripId,
        createdBy: ownerId,
        title: 'Private proposal',
      },
    });

    for (const proposalId of [randomUUID(), otherProposal.id]) {
      await expect(
        service.findOne(ownerId, tripId, proposalId),
      ).rejects.toMatchObject({
        status: 404,
        response: {
          error: { code: 'PROPOSAL_NOT_FOUND' },
        },
      });
    }
  });

  it('hides lists and details from non-members', async () => {
    const created = await service.create(ownerId, tripId, input);

    await expect(service.findAll(outsiderId, tripId)).rejects.toMatchObject({
      status: 404,
      response: {
        error: { code: 'TRIP_NOT_FOUND' },
      },
    });

    await expect(
      service.findOne(outsiderId, tripId, created.proposal.id),
    ).rejects.toMatchObject({
      status: 404,
      response: {
        error: { code: 'TRIP_NOT_FOUND' },
      },
    });
  });

  it('creates the first Vote and returns updated statistics', async () => {
    const created = await service.create(ownerId, tripId, input);
    const proposalId = created.proposal.id;

    const result = await service.vote(ownerId, tripId, proposalId, {
      decision: 'AGREE',
    });

    expect(result.proposal).toMatchObject({
      id: proposalId,
      status: 'PENDING',
      currentUserDecision: 'AGREE',
      voteSummary: {
        agreeCount: 1,
        rejectCount: 0,
        pendingCount: 1,
        participantCount: 2,
        requiredAgreeCount: 2,
        canAdopt: false,
      },
    });

    const votes = await prisma.proposalVote.findMany({
      where: {
        proposalId,
        userId: ownerId,
      },
    });

    expect(votes).toHaveLength(1);
    expect(votes[0].decision).toBe('AGREE');
  });
  it('updates an existing Vote without creating a duplicate', async () => {
    const created = await service.create(ownerId, tripId, input);
    const proposalId = created.proposal.id;

    await service.vote(ownerId, tripId, proposalId, {
      decision: 'AGREE',
    });

    const result = await service.vote(ownerId, tripId, proposalId, {
      decision: 'REJECT',
    });

    // Repeating the same decision must not create another row.
    await service.vote(ownerId, tripId, proposalId, {
      decision: 'REJECT',
    });

    const votes = await prisma.proposalVote.findMany({
      where: {
        proposalId,
        userId: ownerId,
      },
    });

    expect(votes).toHaveLength(1);
    expect(votes[0].decision).toBe('REJECT');

    expect(result.proposal.voteSummary).toMatchObject({
      agreeCount: 0,
      rejectCount: 1,
      pendingCount: 1,
      canAdopt: false,
    });

    expect(result.proposal.currentUserDecision).toBe('REJECT');
  });
  it('recalculates majority when a member changes their Vote', async () => {
    const created = await service.create(ownerId, tripId, input);
    const proposalId = created.proposal.id;

    await service.vote(ownerId, tripId, proposalId, {
      decision: 'AGREE',
    });

    const majority = await service.vote(memberId, tripId, proposalId, {
      decision: 'AGREE',
    });

    expect(majority.proposal.voteSummary).toMatchObject({
      agreeCount: 2,
      rejectCount: 0,
      pendingCount: 0,
      participantCount: 2,
      requiredAgreeCount: 2,
      canAdopt: true,
    });

    const changed = await service.vote(memberId, tripId, proposalId, {
      decision: 'REJECT',
    });

    expect(changed.proposal.voteSummary).toMatchObject({
      agreeCount: 1,
      rejectCount: 1,
      pendingCount: 0,
      requiredAgreeCount: 2,
      canAdopt: false,
    });

    expect(changed.proposal.status).toBe('PENDING');
  });
  it('counts non-voters when calculating strict majority', async () => {
    const created = await service.create(ownerId, tripId, input);
    const proposalId = created.proposal.id;

    await prisma.tripMember.create({
      data: {
        tripId,
        userId: outsiderId,
        role: 'MEMBER',
      },
    });

    const oneAgree = await service.vote(ownerId, tripId, proposalId, {
      decision: 'AGREE',
    });

    expect(oneAgree.proposal.voteSummary).toMatchObject({
      agreeCount: 1,
      rejectCount: 0,
      pendingCount: 2,
      participantCount: 3,
      requiredAgreeCount: 2,
      canAdopt: false,
    });

    const twoAgree = await service.vote(memberId, tripId, proposalId, {
      decision: 'AGREE',
    });

    expect(twoAgree.proposal.voteSummary).toMatchObject({
      agreeCount: 2,
      pendingCount: 1,
      participantCount: 3,
      requiredAgreeCount: 2,
      canAdopt: true,
    });
  });
  it('recalculates eligibility when Trip membership changes', async () => {
    const created = await service.create(ownerId, tripId, input);
    const proposalId = created.proposal.id;

    await service.vote(ownerId, tripId, proposalId, {
      decision: 'AGREE',
    });

    await service.vote(memberId, tripId, proposalId, {
      decision: 'AGREE',
    });

    const initial = await service.findOne(ownerId, tripId, proposalId);

    expect(initial.proposal.voteSummary.canAdopt).toBe(true);

    // Third member joins: 2 of 3 still forms a majority.
    await prisma.tripMember.create({
      data: {
        tripId,
        userId: outsiderId,
        role: 'MEMBER',
      },
    });

    const threeMembers = await service.findOne(ownerId, tripId, proposalId);

    expect(threeMembers.proposal.voteSummary).toMatchObject({
      participantCount: 3,
      requiredAgreeCount: 2,
      canAdopt: true,
    });

    // Fourth member joins: 2 of 4 is no longer a strict majority.
    const fourthUser = await createUser('proposal-fourth');

    await prisma.tripMember.create({
      data: {
        tripId,
        userId: fourthUser.id,
        role: 'MEMBER',
      },
    });

    const fourMembers = await service.findOne(ownerId, tripId, proposalId);

    expect(fourMembers.proposal.voteSummary).toMatchObject({
      agreeCount: 2,
      participantCount: 4,
      pendingCount: 2,
      requiredAgreeCount: 3,
      canAdopt: false,
    });

    expect(fourMembers.proposal.status).toBe('PENDING');
  });
  it('rejects Votes from users without current membership', async () => {
    const created = await service.create(ownerId, tripId, input);
    const proposalId = created.proposal.id;

    await expect(
      service.vote(outsiderId, tripId, proposalId, {
        decision: 'AGREE',
      }),
    ).rejects.toMatchObject({
      status: 404,
      response: {
        error: { code: 'TRIP_NOT_FOUND' },
      },
    });

    await prisma.tripMember.delete({
      where: {
        tripId_userId: {
          tripId,
          userId: memberId,
        },
      },
    });

    await expect(
      service.vote(memberId, tripId, proposalId, {
        decision: 'REJECT',
      }),
    ).rejects.toMatchObject({
      status: 404,
      response: {
        error: { code: 'TRIP_NOT_FOUND' },
      },
    });

    expect(
      await prisma.proposalVote.count({
        where: { proposalId },
      }),
    ).toBe(0);
  });
  it('rejects missing and cross-Trip Proposal IDs', async () => {
    const otherCreated = await service.create(ownerId, otherTripId, input);

    for (const proposalId of [randomUUID(), otherCreated.proposal.id]) {
      await expect(
        service.vote(ownerId, tripId, proposalId, {
          decision: 'AGREE',
        }),
      ).rejects.toMatchObject({
        status: 404,
        response: {
          error: { code: 'PROPOSAL_NOT_FOUND' },
        },
      });
    }

    expect(await prisma.proposalVote.count()).toBe(0);
  });
  it('rejects voting on an ACCEPTED Proposal', async () => {
    const created = await service.create(ownerId, tripId, input);
    const proposalId = created.proposal.id;

    await prisma.proposal.update({
      where: { id: proposalId },
      data: { status: 'ACCEPTED' },
    });

    await expect(
      service.vote(ownerId, tripId, proposalId, {
        decision: 'AGREE',
      }),
    ).rejects.toMatchObject({
      status: 409,
      response: {
        error: { code: 'PROPOSAL_VOTING_CLOSED' },
      },
    });

    expect(
      await prisma.proposalVote.count({
        where: { proposalId },
      }),
    ).toBe(0);
  });
  it('keeps one Vote row under concurrent requests', async () => {
    const created = await service.create(ownerId, tripId, input);
    const proposalId = created.proposal.id;

    await Promise.all([
      service.vote(ownerId, tripId, proposalId, {
        decision: 'AGREE',
      }),
      service.vote(ownerId, tripId, proposalId, {
        decision: 'REJECT',
      }),
    ]);

    const votes = await prisma.proposalVote.findMany({
      where: {
        proposalId,
        userId: ownerId,
      },
    });

    expect(votes).toHaveLength(1);
    expect(['AGREE', 'REJECT']).toContain(votes[0].decision);

    const result = await service.findOne(ownerId, tripId, proposalId);

    expect(result.proposal.currentUserDecision).toBe(votes[0].decision);

    expect(
      result.proposal.voteSummary.agreeCount +
        result.proposal.voteSummary.rejectCount,
    ).toBe(1);
  });

  it('excludes a former member vote from current statistics', async () => {
    const created = await service.create(ownerId, tripId, input);
    const proposalId = created.proposal.id;

    // Both users vote while they are current Trip members.
    await service.vote(ownerId, tripId, proposalId, {
      decision: 'REJECT',
    });

    await service.vote(memberId, tripId, proposalId, {
      decision: 'AGREE',
    });

    // Initially, both votes count.
    const before = await service.findOne(ownerId, tripId, proposalId);

    expect(before.proposal.voteSummary).toMatchObject({
      agreeCount: 1,
      rejectCount: 1,
      pendingCount: 0,
      participantCount: 2,
      requiredAgreeCount: 2,
      canAdopt: false,
    });

    // Simulate the loss of Membership.
    // The actual Leave transaction belongs to #89.
    await prisma.tripMember.delete({
      where: {
        tripId_userId: {
          tripId,
          userId: memberId,
        },
      },
    });

    // Read the Proposal as the remaining OWNER.
    const after = await service.findOne(ownerId, tripId, proposalId);

    expect(after.proposal.voteSummary).toMatchObject({
      agreeCount: 0,
      rejectCount: 1,
      pendingCount: 0,
      participantCount: 1,
      requiredAgreeCount: 1,
      canAdopt: false,
    });

    expect(after.proposal.currentUserDecision).toBe('REJECT');
    expect(after.proposal.status).toBe('PENDING');
  });

  it('counts concurrent votes from different members correctly', async () => {
    const created = await service.create(ownerId, tripId, input);
    const proposalId = created.proposal.id;

    // Two different members vote concurrently.
    await Promise.all([
      service.vote(ownerId, tripId, proposalId, {
        decision: 'AGREE',
      }),
      service.vote(memberId, tripId, proposalId, {
        decision: 'AGREE',
      }),
    ]);

    // Verify persistence.
    const votes = await prisma.proposalVote.findMany({
      where: { proposalId },
    });

    expect(votes).toHaveLength(2);

    expect(votes.every((vote) => vote.decision === 'AGREE')).toBe(true);

    // Verify the canonical result.
    const result = await service.findOne(ownerId, tripId, proposalId);

    expect(result.proposal.voteSummary).toMatchObject({
      agreeCount: 2,
      rejectCount: 0,
      pendingCount: 0,
      participantCount: 2,
      requiredAgreeCount: 2,
      canAdopt: true,
    });

    // Voting alone must not adopt the Proposal.
    expect(result.proposal.status).toBe('PENDING');
  });

  it('adopts a Proposal and creates one linked Activity', async () => {
    const { proposalId, dayId } = await prepareAdoption();

    const result = await service.adopt(
      memberId,
      tripId,
      proposalId,
      adoptionInput(dayId),
    );

    expect(result.proposal).toMatchObject({
      id: proposalId,
      status: 'ACCEPTED',
      voteSummary: {
        agreeCount: 2,
        requiredAgreeCount: 2,
        canAdopt: false,
      },
    });

    expect(result.activity).toMatchObject({
      tripId,
      itineraryDayId: dayId,
      proposalId,
      title: 'Visit Louvre',
      startTime: '10:00',
      endTime: '12:00',
      version: 1,
      createdBy: { id: memberId },
      updatedBy: { id: memberId },
    });

    expect(await prisma.activity.count({ where: { proposalId } })).toBe(1);

    expect(
      (
        await prisma.proposal.findUniqueOrThrow({
          where: { id: proposalId },
        })
      ).status,
    ).toBe('ACCEPTED');
  });

  it('rejects Adoption without strict majority', async () => {
    const { proposalId, dayId } = await prepareAdoption();

    const third = await createUser('adoption-third');
    const fourth = await createUser('adoption-fourth');

    await prisma.tripMember.createMany({
      data: [
        { tripId, userId: third.id, role: 'MEMBER' },
        { tripId, userId: fourth.id, role: 'MEMBER' },
      ],
    });

    await expect(
      service.adopt(ownerId, tripId, proposalId, adoptionInput(dayId)),
    ).rejects.toMatchObject({
      status: 409,
      response: {
        error: { code: 'PROPOSAL_MAJORITY_LOST' },
      },
    });

    expect(await prisma.activity.count({ where: { proposalId } })).toBe(0);

    const saved = await prisma.proposal.findUniqueOrThrow({
      where: { id: proposalId },
    });

    expect(saved.status).toBe('PENDING');
  });

  it('rejects a second Adoption', async () => {
    const { proposalId, dayId } = await prepareAdoption();
    const data = adoptionInput(dayId);

    await service.adopt(ownerId, tripId, proposalId, data);

    await expect(
      service.adopt(memberId, tripId, proposalId, data),
    ).rejects.toMatchObject({
      status: 409,
      response: {
        error: { code: 'PROPOSAL_ALREADY_ACCEPTED' },
      },
    });

    expect(await prisma.activity.count({ where: { proposalId } })).toBe(1);
  });

  it('rejects Adoption by a non-member', async () => {
    const { proposalId, dayId } = await prepareAdoption();

    await expect(
      service.adopt(outsiderId, tripId, proposalId, adoptionInput(dayId)),
    ).rejects.toMatchObject({
      status: 404,
      response: {
        error: { code: 'TRIP_NOT_FOUND' },
      },
    });

    expect(await prisma.activity.count()).toBe(0);
  });

  it('rejects a Day from another Trip', async () => {
    const { proposalId } = await prepareAdoption();

    const foreignDay = await prisma.itineraryDay.create({
      data: {
        tripId: otherTripId,
        dayNumber: 1,
        date: new Date('2027-01-01T00:00:00.000Z'),
      },
    });

    await expect(
      service.adopt(ownerId, tripId, proposalId, adoptionInput(foreignDay.id)),
    ).rejects.toMatchObject({
      status: 400,
      response: {
        error: { code: 'ACTIVITY_DAY_INVALID' },
      },
    });

    expect(await prisma.activity.count()).toBe(0);
  });

  it('rejects an invalid Activity time range', async () => {
    const { proposalId, dayId } = await prepareAdoption();

    await expect(
      service.adopt(ownerId, tripId, proposalId, {
        ...adoptionInput(dayId),
        startTime: '18:00',
        endTime: '09:00',
      }),
    ).rejects.toMatchObject({
      status: 400,
      response: {
        error: { code: 'VALIDATION_ERROR' },
      },
    });

    expect(await prisma.activity.count()).toBe(0);
    expect(
      (
        await prisma.proposal.findUniqueOrThrow({
          where: { id: proposalId },
        })
      ).status,
    ).toBe('PENDING');
  });

  it('allows exactly one concurrent Adoption', async () => {
    const { proposalId, dayId } = await prepareAdoption();
    const data = adoptionInput(dayId);
    realtimeMock.emitToTrip.mockClear();

    const results = await Promise.allSettled([
      service.adopt(ownerId, tripId, proposalId, data),
      service.adopt(memberId, tripId, proposalId, data),
    ]);

    const succeeded = results.filter((result) => result.status === 'fulfilled');

    const failed = results.filter((result) => result.status === 'rejected');

    expect(succeeded).toHaveLength(1);
    expect(failed).toHaveLength(1);

    const rejected = failed[0] as PromiseRejectedResult;
    expect(rejected.reason).toMatchObject({
      status: 409,
      response: {
        error: { code: 'PROPOSAL_ALREADY_ACCEPTED' },
      },
    });

    const activities = await prisma.activity.findMany({
      where: { proposalId },
    });

    expect(activities).toHaveLength(1);
    expect(
      (
        await prisma.proposal.findUniqueOrThrow({
          where: { id: proposalId },
        })
      ).status,
    ).toBe('ACCEPTED');
    expect(realtimeMock.emitToTrip).toHaveBeenCalledTimes(1);

    expect(realtimeMock.emitToTrip).toHaveBeenCalledWith(
      tripId,
      'proposal:adopted',
      expect.objectContaining({
        proposal: expect.objectContaining({
          id: proposalId,
          status: 'ACCEPTED',
        }),
      }),
    );
  });

  it('rechecks majority after waiting for the Trip lock', async () => {
    const { proposalId, dayId } = await prepareAdoption();
    const client = await testDatabase.connect();

    try {
      await client.query('BEGIN');

      // Hold the Trip lock in a separate transaction.
      await client.query(
        'SELECT id FROM "trip" WHERE id = $1::uuid FOR UPDATE',
        [tripId],
      );

      // Adoption must wait for this transaction to finish.
      const pending = service.adopt(
        ownerId,
        tripId,
        proposalId,
        adoptionInput(dayId),
      );
      void pending.catch(() => undefined);

      // Remove the required majority before releasing the lock.
      await client.query(
        `UPDATE proposal_vote SET decision = 'REJECT'
         WHERE proposal_id = $1::uuid
           AND user_id = $2::uuid`,
        [proposalId, memberId],
      );

      await client.query('COMMIT');

      await expect(pending).rejects.toMatchObject({
        status: 409,
        response: {
          error: { code: 'PROPOSAL_MAJORITY_LOST' },
        },
      });

      expect(await prisma.activity.count({ where: { proposalId } })).toBe(0);
    } finally {
      await client.query('ROLLBACK').catch(() => undefined);
      client.release();
    }
  });

  it('rolls back Activity when Proposal update fails', async () => {
    const { proposalId, dayId } = await prepareAdoption();
    realtimeMock.emitToTrip.mockClear();
    // Test-only function that rejects the ACCEPTED transition.
    await testDatabase.query(`
      CREATE FUNCTION reject_adoption_in_test()
      RETURNS trigger
      LANGUAGE plpgsql
      AS $$
      BEGIN
        IF NEW.status = 'ACCEPTED' THEN
          RAISE EXCEPTION 'forced adoption rollback';
        END IF;
        RETURN NEW;
      END;
      $$;
    `);

    await testDatabase.query(`
      CREATE TRIGGER reject_adoption_in_test
      BEFORE UPDATE OF status ON "proposal"
      FOR EACH ROW
      EXECUTE FUNCTION reject_adoption_in_test();
    `);

    try {
      await expect(
        service.adopt(ownerId, tripId, proposalId, adoptionInput(dayId)),
      ).rejects.toThrow();

      expect(await prisma.activity.count({ where: { proposalId } })).toBe(0);

      const saved = await prisma.proposal.findUniqueOrThrow({
        where: { id: proposalId },
      });

      expect(saved.status).toBe('PENDING');
      expect(realtimeMock.emitToTrip).not.toHaveBeenCalled();
    } finally {
      await testDatabase.query(
        'DROP TRIGGER IF EXISTS reject_adoption_in_test ON "proposal"',
      );
      await testDatabase.query(
        'DROP FUNCTION IF EXISTS reject_adoption_in_test()',
      );
    }
  });

  it('broadcasts Proposal creation only after commit', async () => {
    let persistedStatus: string | undefined;

    realtimeMock.emitToTrip.mockImplementationOnce(async () => {
      const saved = await prisma.proposal.findFirst({
        where: { tripId, title: input.title },
      });

      persistedStatus = saved?.status;
    });

    const result = await service.create(ownerId, tripId, input);

    expect(persistedStatus).toBe('PENDING');

    expect(realtimeMock.emitToTrip).toHaveBeenCalledWith(
      tripId,
      'proposal:created',
      expect.objectContaining({
        proposal: expect.objectContaining({
          id: result.proposal.id,
          status: 'PENDING',
        }),
      }),
    );

    const payload = realtimeMock.emitToTrip.mock.calls[0][2];

    expect(payload.proposal).not.toHaveProperty('currentUserDecision');
  });

  it('keeps a committed Proposal when broadcasting fails', async () => {
    realtimeMock.emitToTrip.mockRejectedValueOnce(
      new Error('Simulated realtime failure'),
    );

    const result = await service.create(ownerId, tripId, input);

    expect(result.proposal.status).toBe('PENDING');

    expect(
      await prisma.proposal.findUnique({
        where: { id: result.proposal.id },
      }),
    ).not.toBeNull();
  });
});
