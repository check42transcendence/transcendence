import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import type { GetMessagesResponse } from '@tripcollab/shared';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';

import { assertTestDatabaseUrl } from '../scripts/test-database-url.mjs';
import { AppModule } from '../src/app.module.js';
import { PrismaService } from '../src/database/prisma.service.js';

describe('Trip chat HTTP (#166)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let tripId: string;
  let ownerCookie: string;
  let memberCookie: string;
  let outsiderCookie: string;
  const ownerId = randomUUID();
  const memberId = randomUUID();
  const userIds = [ownerId, memberId, randomUUID()];
  const path = () => `/api/trips/${tripId}/messages`;
  const client = () => request(app.getHttpServer());

  beforeAll(async () => {
    assertTestDatabaseUrl('DATABASE_URL');
    vi.stubEnv('JWT_SECRET', 'local-chat-http-test-secret');
    const fixture = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = fixture.createNestApplication();
    app.use(cookieParser());
    app.setGlobalPrefix('api');
    await app.init();

    prisma = fixture.get(PrismaService);
    await prisma.user.createMany({
      data: userIds.map((id) => ({
        id,
        email: `${id}@example.invalid`,
        username: `chat-${id.slice(0, 8)}`,
        passwordHash: 'test-placeholder',
      })),
    });
    const jwt = fixture.get(JwtService);
    [ownerCookie, memberCookie, outsiderCookie] = userIds.map(
      (sub) => `token=${jwt.sign({ sub })}`,
    );
  });

  async function createTrip() {
    return prisma.trip.create({
      data: {
        title: 'Chat test',
        destination: 'Paris',
        createdBy: ownerId,
        startDate: new Date('2027-01-01'),
        endDate: new Date('2027-01-02'),
        members: {
          create: [
            { userId: ownerId, role: 'OWNER' },
            { userId: memberId, role: 'MEMBER' },
          ],
        },
      },
    });
  }

  beforeEach(async () => {
    tripId = (await createTrip()).id;
  });

  afterEach(async () => {
    await prisma.trip.deleteMany({ where: { createdBy: ownerId } });
  });

  afterAll(async () => {
    try {
      await prisma?.user.deleteMany({ where: { id: { in: userIds } } });
    } finally {
      vi.unstubAllEnvs();
      await app?.close();
    }
  });

  it('lets a member send a message and the owner read it back', async () => {
    const content = '  Hello Paris!  ';
    const sent = await client()
      .post(path())
      .set('Cookie', memberCookie)
      .send({ content })
      .expect(201);

    expect(sent.body.message).toEqual({
      id: expect.any(String),
      tripId,
      sender: { id: memberId, username: `chat-${memberId.slice(0, 8)}` },
      content,
      createdAt: expect.any(String),
    });

    const history = await client()
      .get(path())
      .set('Cookie', ownerCookie)
      .expect(200);
    expect(history.body).toEqual({
      messages: [sent.body.message],
      hasMore: false,
      nextCursor: null,
    });
  });

  it('assigns consecutive sequences to concurrent sends within a trip', async () => {
    const sent = await Promise.all(
      [ownerCookie, memberCookie, ownerCookie, memberCookie].map((cookie, i) =>
        client()
          .post(path())
          .set('Cookie', cookie)
          .send({ content: `Concurrent message ${i}` })
          .expect(201),
      ),
    );

    // Request order need not match the order in which the trip lock was acquired.
    const rows = await prisma.chatMessage.findMany({
      where: { tripId },
      orderBy: { sequence: 'asc' },
      select: { id: true, sequence: true },
    });
    expect(rows.map((row) => row.sequence)).toEqual([1, 2, 3, 4]);
    expect(rows.map((row) => row.id).sort()).toEqual(
      sent.map((response) => response.body.message.id).sort(),
    );
    const trip = await prisma.trip.findUniqueOrThrow({
      where: { id: tripId },
      select: { lastMessageSequence: true },
    });
    expect(trip.lastMessageSequence).toBe(4);
  });

  it('paginates by sequence in both directions despite reversed and tied timestamps', async () => {
    // Both timestamps and UUIDs would put these messages in the wrong order.
    const ids = Array.from({ length: 5 }, () => randomUUID())
      .sort()
      .reverse();
    const seconds = [5, 4, 4, 2, 1];
    await prisma.chatMessage.createMany({
      data: ids.map((id, i) => ({
        id,
        tripId,
        senderId: memberId,
        content: String(i),
        sequence: i + 1,
        createdAt: new Date(Date.UTC(2027, 0, 1, 10, 0, seconds[i])),
      })),
    });
    async function page(query: { before?: string; after?: string }) {
      const response = await client()
        .get(path())
        .set('Cookie', ownerCookie)
        .query({ limit: 2, ...query })
        .expect(200);
      const { messages, hasMore, nextCursor } =
        response.body as GetMessagesResponse;
      return [messages.map((m) => m.id), hasMore, nextCursor];
    }

    expect(await page({})).toEqual([ids.slice(3), true, ids[3]]);
    expect(await page({ before: ids[3] })).toEqual([
      ids.slice(1, 3),
      true,
      ids[1],
    ]);
    expect(await page({ before: ids[1] })).toEqual([[ids[0]], false, null]);
    expect(await page({ after: ids[0] })).toEqual([
      ids.slice(1, 3),
      true,
      ids[2],
    ]);
    expect(await page({ after: ids[2] })).toEqual([ids.slice(3), false, null]);
    expect(await page({ after: ids[4] })).toEqual([[], false, null]);
  });

  it('returns a null sender for messages retained after account deletion', async () => {
    // Seed the state produced by ON DELETE SET NULL.
    const saved = await prisma.chatMessage.create({
      data: {
        tripId,
        sequence: 1,
        senderId: null,
        content: 'Meet at the station',
      },
    });
    const history = await client()
      .get(path())
      .set('Cookie', ownerCookie)
      .expect(200);
    expect(history.body.messages).toEqual([
      expect.objectContaining({
        id: saved.id,
        sender: null,
        content: saved.content,
      }),
    ]);
  });

  it('rejects invalid content and accepts exactly 2000 characters', async () => {
    for (const content of ['', 123, 'x'.repeat(2001)]) {
      await client()
        .post(path())
        .set('Cookie', memberCookie)
        .send({ content })
        .expect(400);
    }
    await client()
      .post(path())
      .set('Cookie', memberCookie)
      .send({ content: 'x'.repeat(2000) })
      .expect(201);
    expect(await prisma.chatMessage.count({ where: { tripId } })).toBe(1);
  });

  it('rejects NUL characters without saving a message or advancing the counter', async () => {
    for (const content of ['\u0000', 'Hello\u0000Bob']) {
      const response = await client()
        .post(path())
        .set('Cookie', memberCookie)
        .send({ content })
        .expect(400);
      expect(response.body.error.code).toBe('VALIDATION_ERROR');
    }

    expect(await prisma.chatMessage.count({ where: { tripId } })).toBe(0);
    const trip = await prisma.trip.findUniqueOrThrow({
      where: { id: tripId },
      select: { lastMessageSequence: true },
    });
    expect(trip.lastMessageSequence).toBe(0);
  });

  it('preserves literal escape text, spaces and newlines', async () => {
    const content = '  Hello\n\\u0000 Bob  ';
    const response = await client()
      .post(path())
      .set('Cookie', memberCookie)
      .send({ content })
      .expect(201);
    expect(response.body.message.content).toBe(content);
  });

  it('rejects unknown and cross-trip cursors', async () => {
    const other = await createTrip();
    const foreign = await prisma.chatMessage.create({
      data: {
        tripId: other.id,
        sequence: 1,
        senderId: ownerId,
        content: 'Other trip',
      },
    });
    for (const query of [{ before: foreign.id }, { after: randomUUID() }]) {
      const response = await client()
        .get(path())
        .set('Cookie', memberCookie)
        .query(query)
        .expect(400);
      expect(response.body.error.code).toBe('VALIDATION_ERROR');
    }
  });

  it('rejects before and after together even when both cursors are valid', async () => {
    const [after, before] = [randomUUID(), randomUUID()];
    await prisma.chatMessage.createMany({
      data: [after, before].map((id, i) => ({
        id,
        tripId,
        senderId: memberId,
        sequence: i + 1,
        content: String(i),
      })),
    });
    await client()
      .get(path())
      .set('Cookie', memberCookie)
      .query({ before, after })
      .expect(400);
  });

  it('rejects invalid limits and forged senders', async () => {
    for (const query of [{ limit: 0 }, { limit: 101 }]) {
      await client()
        .get(path())
        .set('Cookie', memberCookie)
        .query(query)
        .expect(400);
    }
    await client()
      .post(path())
      .set('Cookie', memberCookie)
      .send({ content: 'test', senderId: ownerId })
      .expect(400);
  });

  it('denies access to unauthenticated users, outsiders and former members', async () => {
    await client().get(path()).expect(401);
    await client().post(path()).send({ content: 'test' }).expect(401);
    await prisma.tripMember.delete({
      where: { tripId_userId: { tripId, userId: memberId } },
    });
    for (const cookie of [outsiderCookie, memberCookie]) {
      await client().get(path()).set('Cookie', cookie).expect(404);
      await client()
        .post(path())
        .set('Cookie', cookie)
        .send({ content: 'test' })
        .expect(404);
    }
    expect(await prisma.chatMessage.count({ where: { tripId } })).toBe(0);
  });
});
