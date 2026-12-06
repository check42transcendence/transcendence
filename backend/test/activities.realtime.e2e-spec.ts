import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import type { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { io, type Socket } from 'socket.io-client';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Activity, RealtimeEnvelope, SubscriptionAck } from '@tripcollab/shared';

import { assertTestDatabaseUrl } from '../scripts/test-database-url.mjs';
import { AppModule } from '../src/app.module.js';
import { PrismaService } from '../src/database/prisma.service.js';

interface Received {
  name: string;
  envelope: RealtimeEnvelope<Record<string, unknown>>;
}

// Uses the real RealtimeService: nothing is mocked on the delivery path.
describe('Activity realtime delivery (#100)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  let serverUrl: string;

  const clients: Socket[] = [];
  const tripIds: string[] = [];
  const userIds: string[] = [];

  beforeAll(async () => {
    assertTestDatabaseUrl('DATABASE_URL');
    vi.stubEnv('JWT_SECRET', 'local-activity-realtime-test-secret');

    const fixture = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = fixture.createNestApplication();
    app.use(cookieParser());
    app.setGlobalPrefix('api');
    await app.init();
    await app.listen(0);

    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);
    serverUrl = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
  });

  afterEach(async () => {
    for (const client of clients.splice(0)) client.disconnect();
    for (const id of tripIds.splice(0)) await prisma.trip.deleteMany({ where: { id } });
    for (const id of userIds.splice(0)) await prisma.user.deleteMany({ where: { id } });
  });

  afterAll(async () => {
    await app?.close();
    vi.unstubAllEnvs();
  });

  // ---------- helpers ----------

  const cookieFor = (userId: string) => `token=${jwt.sign({ sub: userId })}`;
  const collection = (tripId: string) => `/api/trips/${tripId}/activities`;

  async function createUser() {
    const unique = randomUUID().replaceAll('-', '');
    const user = await prisma.user.create({
      data: {
        email: `rt-act-${unique}@example.test`,
        username: `ra_${unique.slice(0, 20)}`,
        passwordHash: 'not-a-real-password-hash',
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
      extraHeaders: { Cookie: cookie },
    });
    clients.push(client);

    return new Promise((resolve, reject) => {
      client.once('connect', () => resolve(client));
      client.once('connect_error', reject);
    });
  }

  function subscribe(client: Socket, tripId: string): Promise<SubscriptionAck> {
    return client.timeout(2000).emitWithAck('trip:subscribe', { tripId });
  }

  function record(client: Socket): Received[] {
    const list: Received[] = [];
    for (const name of ['activity:created', 'activity:updated', 'activity:deleted']) {
      client.on(name, (envelope: Received['envelope']) => list.push({ name, envelope }));
    }
    return list;
  }

  const activityOf = (item: Received) => item.envelope.data.activity as Activity;

  const validInput = (itineraryDayId: string) => ({
    itineraryDayId,
    title: 'Visit Louvre',
    startTime: '09:00',
    endTime: '11:00',
    location: 'Paris',
    description: 'Museum visit',
  });

  // Owner + member subscribed, outsider connected but not a member.
  async function createScenario() {
    const owner = await createUser();
    const member = await createUser();
    const outsider = await createUser();

    const trip = await prisma.trip.create({
      data: {
        title: 'Activity realtime E2E',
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
      data: { tripId: trip.id, dayNumber: 1, date: new Date('2027-01-10T00:00:00.000Z') },
    });

    const ownerSocket = await connect(cookieFor(owner.id));
    const memberSocket = await connect(cookieFor(member.id));
    const outsiderSocket = await connect(cookieFor(outsider.id));

    expect(await subscribe(ownerSocket, trip.id)).toEqual({ ok: true });
    expect(await subscribe(memberSocket, trip.id)).toEqual({ ok: true });

    return {
      owner, member, trip, day,
      ownerCookie: cookieFor(owner.id),
      ownerSocket, memberSocket, outsiderSocket,
    };
  }

  // ---------- tests ----------

  it('delivers created, updated and deleted to the other member', async () => {
    const s = await createScenario();
    const memberEvents = record(s.memberSocket);
    const ownerEvents = record(s.ownerSocket);   // the writer's own socket also receives them

    const created = await request(app.getHttpServer())
      .post(collection(s.trip.id)).set('Cookie', s.ownerCookie)
      .send(validInput(s.day.id)).expect(201);
    const id = created.body.activity.id as string;

    await vi.waitFor(() => expect(memberEvents).toHaveLength(1));
    expect(memberEvents[0].name).toBe('activity:created');
    expect(memberEvents[0].envelope.tripId).toBe(s.trip.id);
    expect(Number.isNaN(Date.parse(memberEvents[0].envelope.occurredAt))).toBe(false);
    expect(memberEvents[0].envelope.data).toEqual({ activity: created.body.activity }); // canonical DTO
    expect(activityOf(memberEvents[0]).version).toBe(1);

    await request(app.getHttpServer())
      .patch(`${collection(s.trip.id)}/${id}`).set('Cookie', s.ownerCookie)
      .send({ expectedVersion: 1, title: 'Louvre tour' }).expect(200);

    await vi.waitFor(() => expect(memberEvents).toHaveLength(2));
    expect(memberEvents[1].name).toBe('activity:updated');
    expect(activityOf(memberEvents[1]).version).toBe(2);
    expect(activityOf(memberEvents[1]).title).toBe('Louvre tour');
    expect(activityOf(memberEvents[1]).updatedBy.id).toBe(s.owner.id);

    await request(app.getHttpServer())
      .delete(`${collection(s.trip.id)}/${id}`).set('Cookie', s.ownerCookie).expect(200);

    await vi.waitFor(() => expect(memberEvents).toHaveLength(3));
    expect(memberEvents[2].name).toBe('activity:deleted');
    expect(memberEvents[2].envelope.data).toEqual({ activityId: id, reopenedProposalId: null });

    await vi.waitFor(() => expect(ownerEvents).toHaveLength(3)); // client must tolerate this echo
  });

  it('emits only after the transaction has committed', async () => {
    const s = await createScenario();

    // When the client is told, the row must already be visible in the database.
    const rowAtDelivery = new Promise<unknown>((resolve) => {
      s.memberSocket.once('activity:created', (envelope: RealtimeEnvelope<{ activity: { id: string } }>) => {
        void prisma.activity.findUnique({ where: { id: envelope.data.activity.id } }).then(resolve);
      });
    });

    await request(app.getHttpServer())
      .post(collection(s.trip.id)).set('Cookie', s.ownerCookie)
      .send(validInput(s.day.id)).expect(201);

    expect(await rowAtDelivery).not.toBeNull();
  });

  it('emits nothing for a stale update or a rejected request', async () => {
    const s = await createScenario();
    const events = record(s.memberSocket);

    const created = await request(app.getHttpServer())
      .post(collection(s.trip.id)).set('Cookie', s.ownerCookie)
      .send(validInput(s.day.id)).expect(201);
    const id = created.body.activity.id as string;
    await vi.waitFor(() => expect(events).toHaveLength(1));

    // 1) stale version -> 409   2) invalid time order -> 400
    await request(app.getHttpServer())
      .patch(`${collection(s.trip.id)}/${id}`).set('Cookie', s.ownerCookie)
      .send({ expectedVersion: 99, title: 'Stale' }).expect(409);
    await request(app.getHttpServer())
      .post(collection(s.trip.id)).set('Cookie', s.ownerCookie)
      .send({ ...validInput(s.day.id), startTime: '12:00', endTime: '10:00' }).expect(400);

    // Control: one valid update. If the failures had emitted, they would appear before it.
    await request(app.getHttpServer())
      .patch(`${collection(s.trip.id)}/${id}`).set('Cookie', s.ownerCookie)
      .send({ expectedVersion: 1, title: 'Fresh' }).expect(200);

    await vi.waitFor(() => expect(events).toHaveLength(2));
    expect(events.map((e) => e.name)).toEqual(['activity:created', 'activity:updated']);
    expect(activityOf(events[1]).version).toBe(2);
  });
 
  it('stops delivering Activity events to a member after Leave', async () => {
    const s = await createScenario();
    const ownerEvents = record(s.ownerSocket);
    const memberEvents = record(s.memberSocket);

    // Control: while still a member, the event arrives.
    await request(app.getHttpServer())
      .post(collection(s.trip.id)).set('Cookie', s.ownerCookie)
      .send(validInput(s.day.id)).expect(201);
    await vi.waitFor(() => expect(memberEvents).toHaveLength(1));

    // The member leaves through the real HTTP API.
    await request(app.getHttpServer())
      .post(`/api/trips/${s.trip.id}/leave`)
      .set('Cookie', cookieFor(s.member.id))
      .expect(204);

    // The next committed change reaches the owner but not the departed member,
    // even though the member's socket is still connected.
    await request(app.getHttpServer())
      .post(collection(s.trip.id)).set('Cookie', s.ownerCookie)
      .send({ ...validInput(s.day.id), title: 'After Leave' }).expect(201);

    await vi.waitFor(() => expect(ownerEvents).toHaveLength(2));
    expect(s.memberSocket.connected).toBe(true);
    expect(memberEvents).toHaveLength(1);

    // A departed member cannot subscribe again.
    expect(await subscribe(s.memberSocket, s.trip.id)).toEqual({ ok: false });
  });

  it('does not deliver Activity events to a non-member socket', async () => {
    const s = await createScenario();

    expect(await subscribe(s.outsiderSocket, s.trip.id)).toEqual({ ok: false });

    const outsiderEvents = record(s.outsiderSocket);
    const memberEvents = record(s.memberSocket);

    await request(app.getHttpServer())
      .post(collection(s.trip.id)).set('Cookie', s.ownerCookie)
      .send(validInput(s.day.id)).expect(201);

    await vi.waitFor(() => expect(memberEvents).toHaveLength(1)); // delivery has happened
    expect(outsiderEvents).toHaveLength(0);
  });
});
