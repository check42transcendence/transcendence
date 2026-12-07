
import {
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import type { Prisma } from '../generated/prisma/client.js';

// Delete an adopted Activity and reopen its Proposal atomically.
export async function deleteAdoptedActivityAndReopen(
  tx: Prisma.TransactionClient,
  tripId: string,
  activityId: string,
  proposalId: string,
): Promise<string> {
  const locked = await tx.$queryRaw<Array<{ id: string }>>`
    SELECT "id"
    FROM "proposal"
    WHERE "id" = ${proposalId}::uuid
      AND "trip_id" = ${tripId}::uuid
    FOR UPDATE
  `;

  if (locked.length !== 1) {
    throw new ConflictException({
      error: {
        code: 'STATE_CONFLICT',
        message: 'Linked Proposal is unavailable',
        details: {},
      },
    });
  }

  const deleted = await tx.activity.deleteMany({
    where: { id: activityId, tripId, proposalId },
  });

  if (deleted.count !== 1) {
    throw new NotFoundException({
      error: {
        code: 'ACTIVITY_NOT_FOUND',
        message: 'Activity not found',
        details: {},
      },
    });
  }

  const reopened = await tx.proposal.updateMany({
    where: { id: proposalId, tripId, status: 'ACCEPTED' },
    data: { status: 'PENDING' },
  });

  if (reopened.count !== 1) {
    throw new ConflictException({
      error: {
        code: 'STATE_CONFLICT',
        message: 'Proposal cannot be reopened',
        details: {},
      },
    });
  }

  return proposalId;
}
