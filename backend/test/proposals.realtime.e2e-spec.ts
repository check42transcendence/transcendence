
import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import type { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { io, type Socket } from 'socket.io-client';

import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from 'vitest';

import type {
  Proposal,
  ProposalCreatedEventData,
  RealtimeEnvelope,
  RealtimeEventName,
  SubscriptionAck,
} from '@tripcollab/shared';

import { assertTestDatabaseUrl } from '../scripts/test-database-url.mjs';
import { AppModule } from '../src/app.module.js';
import { PrismaService } from '../src/database/prisma.service.js';

type Received = {
  name: RealtimeEventName;
  envelope: RealtimeEnvelope<unknown>;
};

describe('Proposal realtime delivery (#50)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  let serverUrl: string;

  const clients: Socket[] = [];
  const tripIds: string[] = [];
  const userIds: string[] = [];

  beforeAll(async () => {
    assertTestDatabaseUrl('DATABASE_URL');

    vi.stubEnv(
      'JWT_SECRET',
      'local-proposal-realtime-test-secret',
    );

    const fixture = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = fixture.createNestApplication();
    app.use(cookieParser());
    app.setGlobalPrefix('api');

    await app.init();
    await app.listen(0);

    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);

    const address = app.getHttpServer().address() as AddressInfo;

    serverUrl = `http://127.0.0.1:${address.port}`;
  });

  afterEach(async () => {
    for (const client of clients.splice(0)) {
      client.disconnect();
    }

    for (const id of tripIds.splice(0)) {
      await prisma.trip.deleteMany({ where: { id } });
    }

    for (const id of userIds.splice(0)) {
      await prisma.user.deleteMany({ where: { id } });
    }
  });

  afterAll(async () => {
    await app?.close();
    vi.unstubAllEnvs();
  });

  function cookieFor(userId: string): string {
    return `token=${jwt.sign({ sub: userId })}`;
  }

  async function createUser() {
    const unique = randomUUID().replaceAll('-', '');

    const user = await prisma.user.create({
      data: {
        email: `rt-proposal-${unique}@example.test`,
        username: `rp_${unique.slice(0, 20)}`,
        passwordHash: 'test-placeholder',
      },
    });

    userIds.push(user.id);
    return user;
  }

  function connect(cookie: string): Promise<Socket> {
    const client = io(serverUrl, {
      path: '/socket.io',
      transports: ['websocket'],
      reconnection: false,
      autoConnect: false,
      timeout: 5000,
      extraHeaders: { Cookie: cookie },
    });

    clients.push(client);

    return new Promise((resolve, reject) => {
      client.once('connect', () => resolve(client));
      client.once('connect_error', reject);
      client.connect();
    });
  }

  function subscribe(
    client: Socket,
    tripId: string,
  ): Promise<SubscriptionAck> {
    return client
      .timeout(2000)
      .emitWithAck('trip:subscribe', { tripId });
  }

  function record(client: Socket): Received[] {
    const received: Received[] = [];

    const names: RealtimeEventName[] = [
      'proposal:created',
      'proposal:vote-updated',
      'proposal:adopted',
      'proposal:reopened',
      'activity:deleted',
    ];

    for (const name of names) {
      client.on(
        name,
        (envelope: RealtimeEnvelope<unknown>) => {
          received.push({ name, envelope });
        },
      );
    }

    return received;
  }

  async function createScenario() {
    const owner = await createUser();
    const member = await createUser();
    const outsider = await createUser();

    const trip = await prisma.trip.create({
      data: {
        title: 'Proposal realtime test',
        destination: 'Paris',
        startDate: new Date('2027-01-10T00:00:00.000Z'),
        endDate: new Date('2027-01-12T00:00:00.000Z'),
        createdBy: owner.id,
        members: {
          create: [
            { userId: owner.id, role: 'OWNER' },
            { userId: member.id, role: 'MEMBER' },
          ],
        },
      },
    });

    tripIds.push(trip.id);

    const day = await prisma.itineraryDay.create({
      data: {
        tripId: trip.id,
        dayNumber: 1,
        date: new Date('2027-01-10T00:00:00.000Z'),
      },
    });

    const ownerCookie = cookieFor(owner.id);
    const memberCookie = cookieFor(member.id);

    const ownerSocket = await connect(ownerCookie);
    const memberSocket = await connect(memberCookie);
    const outsiderSocket = await connect(cookieFor(outsider.id));

    expect(
      await subscribe(ownerSocket, trip.id),
    ).toEqual({ ok: true });

    expect(
      await subscribe(memberSocket, trip.id),
    ).toEqual({ ok: true });

    expect(
      await subscribe(outsiderSocket, trip.id),
    ).toEqual({ ok: false });

    return {
      trip,
      day,
      ownerCookie,
      memberCookie,
      ownerSocket,
      memberSocket,
      outsiderSocket,
    };
  }

  it('delivers committed Proposal changes to authorized members', async () => {
    const s = await createScenario();

    const ownerEvents = record(s.ownerSocket);
    const memberEvents = record(s.memberSocket);
    const outsiderEvents = record(s.outsiderSocket);

    const path = `/api/trips/${s.trip.id}/proposals`;

    // The Proposal must be visible in PostgreSQL at delivery time.
    const rowAtDelivery = new Promise<unknown>((resolve, reject) => {
      s.memberSocket.once(
        'proposal:created',
        (event: RealtimeEnvelope<ProposalCreatedEventData>) => {
          void prisma.proposal.findUnique({
            where: { id: event.data.proposal.id },
          }).then(resolve, reject);
        },
      );
    });

    // 1. Create.
    const created = await request(app.getHttpServer())
      .post(path)
      .set('Cookie', s.ownerCookie)
      .send({ title: 'Visit Louvre' })
      .expect(201);

    const proposal = created.body.proposal as Proposal;
    const proposalPath = `${path}/${proposal.id}`;

    await vi.waitFor(
      () => expect(memberEvents).toHaveLength(1),
    );

    expect(await rowAtDelivery).toMatchObject({
      id: proposal.id,
      status: 'PENDING',
    });

    expect(memberEvents[0]).toMatchObject({
      name: 'proposal:created',
      envelope: {
        tripId: s.trip.id,
        data: {
          proposal: {
            id: proposal.id,
            status: 'PENDING',
          },
        },
      },
    });

    // 2. A REJECT vote keeps the Proposal PENDING.
    const rejectedVote = await request(app.getHttpServer())
      .put(`${proposalPath}/vote`)
      .set('Cookie', s.memberCookie)
      .send({ decision: 'REJECT' })
      .expect(200);

    expect(rejectedVote.body.proposal.status).toBe('PENDING');

    await vi.waitFor(
      () => expect(memberEvents).toHaveLength(2),
    );

    expect(memberEvents[1].envelope.data).toEqual({
      proposalId: proposal.id,
      voteSummary: rejectedVote.body.proposal.voteSummary,
    });

    // 3. Owner agrees. There is still no strict majority.
    await request(app.getHttpServer())
      .put(`${proposalPath}/vote`)
      .set('Cookie', s.ownerCookie)
      .send({ decision: 'AGREE' })
      .expect(200);

    const schedule = {
      itineraryDayId: s.day.id,
      title: 'Visit Louvre',
      startTime: '10:00',
      endTime: '12:00',
    };

    await request(app.getHttpServer())
      .post(`${proposalPath}/adopt`)
      .set('Cookie', s.ownerCookie)
      .send(schedule)
      .expect(409);

    // 4. Member changes REJECT to AGREE.
    const agreed = await request(app.getHttpServer())
      .put(`${proposalPath}/vote`)
      .set('Cookie', s.memberCookie)
      .send({ decision: 'AGREE' })
      .expect(200);

    expect(agreed.body.proposal.voteSummary).toMatchObject({
      agreeCount: 2,
      rejectCount: 0,
      canAdopt: true,
    });

    await vi.waitFor(
      () => expect(memberEvents).toHaveLength(4),
    );

    expect(memberEvents[3].envelope.data).toEqual({
      proposalId: proposal.id,
      voteSummary: agreed.body.proposal.voteSummary,
    });

    // 5. Concurrent Adoption must produce exactly one success.
    const [first, second] = await Promise.all([
      request(app.getHttpServer())
        .post(`${proposalPath}/adopt`)
        .set('Cookie', s.ownerCookie)
        .send(schedule),

      request(app.getHttpServer())
        .post(`${proposalPath}/adopt`)
        .set('Cookie', s.memberCookie)
        .send(schedule),
    ]);

    expect(
      [first.status, second.status].sort((a, b) => a - b),
    ).toEqual([201, 409]);

    const winner = first.status === 201 ? first : second;
    const activityId = winner.body.activity.id as string;

    await vi.waitFor(
      () => expect(memberEvents).toHaveLength(5),
    );

    expect(memberEvents[4]).toMatchObject({
      name: 'proposal:adopted',
      envelope: {
        data: {
          proposal: {
            id: proposal.id,
            status: 'ACCEPTED',
          },
          activity: {
            id: activityId,
            proposalId: proposal.id,
          },
        },
      },
    });

    // 6. Delete the adopted Activity and reopen the Proposal.
    await request(app.getHttpServer())
      .delete(`/api/trips/${s.trip.id}/activities/${activityId}`)
      .set('Cookie', s.ownerCookie)
      .expect(200);

    const expectedNames: RealtimeEventName[] = [
      'proposal:created',
      'proposal:vote-updated',
      'proposal:vote-updated',
      'proposal:vote-updated',
      'proposal:adopted',
      'activity:deleted',
      'proposal:reopened',
    ];

    await vi.waitFor(() => {
      expect(memberEvents.map((event) => event.name))
        .toEqual(expectedNames);

      expect(ownerEvents.map((event) => event.name))
        .toEqual(expectedNames);
    });

    expect(memberEvents[5].envelope.data).toEqual({
      activityId,
      reopenedProposalId: proposal.id,
    });

    expect(memberEvents[6].envelope.data).toMatchObject({
      proposal: {
        id: proposal.id,
        status: 'PENDING',
        voteSummary: {
          agreeCount: 2,
          canAdopt: true,
        },
      },
    });

    expect(outsiderEvents).toHaveLength(0);

    // Room-wide messages must never expose personal votes.
    expect(JSON.stringify(memberEvents))
      .not.toContain('currentUserDecision');

    expect(JSON.stringify(ownerEvents))
      .not.toContain('currentUserDecision');

    expect(
      await prisma.activity.count({
        where: { proposalId: proposal.id },
      }),
    ).toBe(0);

    expect(
      await prisma.proposalVote.count({
        where: { proposalId: proposal.id },
      }),
    ).toBe(2);

    // 7. Member disconnects and misses a subsequent vote.
    s.memberSocket.disconnect();

    await request(app.getHttpServer())
      .put(`${proposalPath}/vote`)
      .set('Cookie', s.ownerCookie)
      .send({ decision: 'REJECT' })
      .expect(200);

    // Reconnect, resubscribe and read the authoritative state.
    const reconnected = await connect(s.memberCookie);

    expect(
      await subscribe(reconnected, s.trip.id),
    ).toEqual({ ok: true });

    const snapshot = await request(app.getHttpServer())
      .get(proposalPath)
      .set('Cookie', s.memberCookie)
      .expect(200);

    expect(snapshot.body.proposal).toMatchObject({
      status: 'PENDING',
      currentUserDecision: 'AGREE',
      voteSummary: {
        agreeCount: 1,
        rejectCount: 1,
        canAdopt: false,
      },
    });
  }, 20000);
});
