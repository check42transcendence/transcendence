
import { Logger } from '@nestjs/common';
import type {
  ProposalRealtimeEventData,
  ProposalRealtimeEventName,
} from '@tripcollab/shared';
import type {
  RealtimeService,
} from '../realtime/realtime.service.js';

const logger = new Logger('ProposalRealtime');

export async function emitProposalAfterCommit<
  K extends ProposalRealtimeEventName,
>(
  realtime: Pick<RealtimeService, 'emitToTrip'>,
  tripId: string,
  eventName: K,
  data: ProposalRealtimeEventData[K],
): Promise<void> {
  try {
    await realtime.emitToTrip(tripId, eventName, data);
  } catch (error: unknown) {
    logger.error(
      `Failed to broadcast ${eventName} (tripId=${tripId})`,
      error instanceof Error ? error.stack : String(error),
    );
  }
}
