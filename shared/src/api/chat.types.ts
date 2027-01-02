import type { UserSummary } from './common.types.js';

export interface ChatMessage {
    id: string;
    tripId: string;
    sender: UserSummary | null;
    content: string;
    createdAt: string;
    sequence: number;
}

export interface CreateMessageRequest {
    content: string;
}

export interface CreateMessageResponse {
    message: ChatMessage;
}

export interface GetMessagesResponse {
    messages: ChatMessage[];
    hasMore: boolean;
    nextCursor: string | null;
}
