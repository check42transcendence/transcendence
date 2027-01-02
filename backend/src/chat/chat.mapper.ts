import type { ChatMessage } from "@tripcollab/shared";
import type { Prisma } from "../generated/prisma/client.js";

export const MESSAGE_INCLUDE = {
    sender: {
        select: {
            id: true,
            username: true,
        },
    },
} satisfies Prisma.ChatMessageInclude;

export type MessageRecord = Prisma.ChatMessageGetPayload<{
    include: typeof MESSAGE_INCLUDE;
}>;

export function toMessageDto(record: MessageRecord): ChatMessage {
    return {
        id: record.id,
        tripId: record.tripId,
        sender: record.sender,
        content: record.content,
        createdAt: record.createdAt.toISOString(),
        sequence: record.sequence,
    };
}
