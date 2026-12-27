import { Prisma } from '../generated/prisma/client.js';
import { NotFoundException } from '@nestjs/common';
import { apiError } from '../common/http/api-error.js';

type Tx = Prisma.TransactionClient;

const tripNotFound = () =>
    new NotFoundException(apiError('TRIP_NOT_FOUND', 'Trip not found'));

// Check Trip membership without acquiring a row lock.
// Return 404 for non-members to avoid revealing whether the Trip exists.
export async function requireMember(
    tx: Tx,
    userId: string,
    tripId: string,
): Promise<void> {
    const membership = await tx.tripMember.findUnique({
        where: { tripId_userId: { tripId, userId } },
        select: { id: true },
    });

    if (!membership) {
        throw tripNotFound();
    }
}

// Lock the Trip before checking membership.
// FOR SHARE allows concurrent operations that acquire shared locks.
// FOR UPDATE serializes operations that modify the Trip itself.
export async function lockTripAndRequireMember(
    tx: Tx,
    userId: string,
    tripId: string,
    lockMode: 'share' | 'update' = 'share'
): Promise<void> {
    const lock = lockMode === 'update'
        ? Prisma.sql`FOR UPDATE`
        : Prisma.sql`FOR SHARE`

    const trips = await tx.$queryRaw<Array<{ id: string }>>`
    SELECT "id"
    FROM "trip"
    WHERE "id" = ${tripId}::uuid
    ${lock}
  `;

    if (trips.length === 0) {
        throw tripNotFound();
    }

    await requireMember(tx, userId, tripId);
}