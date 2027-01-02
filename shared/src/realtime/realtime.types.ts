import type { Activity } from '../api/activities.types.js';
import type { ChatMessage } from '../api/chat.types.js';
import type {
  SharedProposal,
  SharedVoteSummary,
} from '../api/proposals.types.js';

export type UUID = string;
export type ISODateTime = string;

// Every server-to-client domain event uses this envelope.
export interface RealtimeEnvelope<T> {
  tripId: UUID;
  occurredAt: ISODateTime;
  data: T;
}

// Client-to-server subscription protocol.
export interface TripSubscriptionPayload {
  tripId: UUID;
}

export type SubscriptionAck =
  | { ok: true }
  | { ok: false };

// Event names defined by the realtime contract.
export type RealtimeEventName =
  | 'activity:created'
  | 'activity:updated'
  | 'activity:deleted'
  | 'proposal:created'
  | 'proposal:vote-updated'
  | 'proposal:adopted'
  | 'proposal:reopened'
  | 'chat:message:created';

// Activity payloads are fully typed here.
export interface ActivityRealtimeEventData {
  'activity:created': {
    activity: Activity;
  };

  'activity:updated': {
    activity: Activity;
  };

  'activity:deleted': {
    activityId: UUID;
    reopenedProposalId: UUID | null;
  };
}

export type ActivityRealtimeEventName =
  keyof ActivityRealtimeEventData;

export type ActivityRealtimePayload<
  K extends ActivityRealtimeEventName,
> = RealtimeEnvelope<ActivityRealtimeEventData[K]>;

export type ActivityServerToClientEvents = {
  [K in ActivityRealtimeEventName]: (
    event: ActivityRealtimePayload<K>,
  ) => void;
};

// Proposal payloads
export interface ProposalCreatedEventData {
  proposal: SharedProposal;
}

export interface ProposalVoteUpdatedEventData {
  proposalId: UUID;
  voteSummary: SharedVoteSummary;
}

export interface ProposalAdoptedEventData {
  proposal: SharedProposal;
  activity: Activity;
}

export interface ProposalReopenedEventData {
  proposal: SharedProposal;
}

export interface ProposalRealtimeEventData {
  'proposal:created': ProposalCreatedEventData;
  'proposal:vote-updated': ProposalVoteUpdatedEventData;
  'proposal:adopted': ProposalAdoptedEventData;
  'proposal:reopened': ProposalReopenedEventData;
}

export type ProposalRealtimeEventName =
  keyof ProposalRealtimeEventData;

export type ProposalRealtimePayload<
  K extends ProposalRealtimeEventName,
> = RealtimeEnvelope<ProposalRealtimeEventData[K]>;

export type ProposalServerToClientEvents = {
  [K in ProposalRealtimeEventName]: (
    event: ProposalRealtimePayload<K>,
  ) => void;
};

// Chat payloads
export interface ChatRealtimeEventData {
  'chat:message:created': { message: ChatMessage }
};

export type ChatRealtimeEventName = keyof ChatRealtimeEventData;

export type ChatRealtimePayload<
  K extends ChatRealtimeEventName,
> = RealtimeEnvelope<ChatRealtimeEventData[K]>;

export type ChatServerToClientEvents = {
  [K in ChatRealtimeEventName]: (
    event: ChatRealtimePayload<K>,
  ) => void;
};
