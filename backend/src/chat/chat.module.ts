import { Module } from '@nestjs/common';
import { PrismaModule } from '../database/prisma.module.js';
import { ChatController } from './chat.controller.js';
import { ChatService } from './chat.service.js';

@Module({
    imports: [PrismaModule],
    controllers: [ChatController],
    providers: [ChatService],
})
export class ChatModule { }
