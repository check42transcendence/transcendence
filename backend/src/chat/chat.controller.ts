import { Body, Controller, Get, Inject, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ChatService } from './chat.service.js';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import { CreateMessageDto } from './dto/create-message.dto.js';
import { GetMessagesQueryDto } from './dto/get-messages-query.dto.js';

@Controller('trips/:tripId/messages')
export class ChatController {
    constructor(
        @Inject(ChatService)
        private readonly chatService: ChatService
    ) { }

    @Get()
    findAll(
        @CurrentUser() user: { sub: string },
        @Param('tripId', new ParseUUIDPipe()) tripId: string,
        @Query() query: GetMessagesQueryDto,
    ) {
        return this.chatService.findAll(user.sub, tripId, query)
    }

    @Post()
    create(
        @CurrentUser() user: { sub: string },
        @Param('tripId', new ParseUUIDPipe()) tripId: string,
        @Body() input: CreateMessageDto
    ) {
        return this.chatService.create(user.sub, tripId, input)
    }
}
