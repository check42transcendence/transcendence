import {
    BadRequestException,
    Inject,
    Injectable,
    Logger,
} from '@nestjs/common';
import { PrismaService } from '../database/prisma.service.js';
import type {
    ChatRealtimeEventData,
    ChatRealtimeEventName,
    CreateMessageResponse,
    GetMessagesResponse,
} from '@tripcollab/shared';
import { CreateMessageDto } from './dto/create-message.dto.js';
import { lockTripAndRequireMember, requireMember } from '../trips/trip-membership.js';
import { MESSAGE_INCLUDE, toMessageDto } from './chat.mapper.js';
import { GetMessagesQueryDto } from './dto/get-messages-query.dto.js';
import { Prisma } from '../generated/prisma/client.js';
import { apiError } from '../common/http/api-error.js';
import { RealtimeService } from '../realtime/realtime.service.js';

@Injectable()
export class ChatService {
    private readonly logger = new Logger(ChatService.name);

    constructor(
        @Inject(PrismaService)
        private readonly prisma: PrismaService,
        @Inject(RealtimeService)
        private readonly realtime: RealtimeService,
    ) { }

    private async emitAfterCommit<K extends ChatRealtimeEventName>(
        tripId: string,
        eventName: K,
        data: ChatRealtimeEventData[K],
    ): Promise<void> {
        try {
            await this.realtime.emitChatToTrip(tripId, eventName, data);
        }
        catch (error: unknown) {
            this.logger.error(
                `Failed to broadcast ${eventName} (tripId=${tripId})`,
                error instanceof Error ? error.stack : String(error),
            );
        }
    }

    async create(
        userId: string,
        tripId: string,
        input: CreateMessageDto
    ): Promise<CreateMessageResponse> {
        const record = await this.prisma.$transaction(async (tx) => {
            await lockTripAndRequireMember(tx, userId, tripId, 'update')

            const trip = await tx.trip.update({
                where: { id: tripId },
                data: {
                    lastMessageSequence: {
                        increment: 1,
                    },
                },
                select: {
                    lastMessageSequence: true,
                },
            });

            return tx.chatMessage.create({
                data: {
                    tripId,
                    senderId: userId,
                    content: input.content,
                    sequence: trip.lastMessageSequence,
                },
                include: MESSAGE_INCLUDE,
            });
        });

        const message = toMessageDto(record);
        await this.emitAfterCommit(tripId, 'chat:message:created', { message })
        return { message };
    }

    async findAll(
        userId: string,
        tripId: string,
        query: GetMessagesQueryDto,
    ): Promise<GetMessagesResponse> {
        const records = await this.prisma.$transaction(
            async (tx) => {
                await requireMember(tx, userId, tripId);

                const cursor = query.before ?? query.after;
                const direction = query.after ? 'asc' : 'desc';
                if (cursor) {
                    const cursorMessage = await tx.chatMessage.findUnique({
                        where: {
                            id: cursor,
                            tripId,
                        },
                        select: {
                            id: true,
                        },
                    })
                    if (!cursorMessage) {
                        throw new BadRequestException(
                            apiError('VALIDATION_ERROR', 'Invalid request input'),
                        );
                    }
                }

                return tx.chatMessage.findMany({
                    where: { tripId },
                    orderBy: { sequence: direction },
                    ...(cursor
                        ? {
                            cursor: { id: cursor },
                            skip: 1,
                        }
                        : {}),
                    take: query.limit + 1,
                    include: MESSAGE_INCLUDE,
                });
            },
            {
                isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead,
            },
        );

        const hasMore = records.length > query.limit;
        const messages = records.slice(0, query.limit);
        const nextCursor = hasMore
            ? messages[messages.length - 1].id
            : null;
        if (!query.after)
            messages.reverse();
        return {
            messages: messages.map(toMessageDto),
            hasMore,
            nextCursor,
        }
    }
}
