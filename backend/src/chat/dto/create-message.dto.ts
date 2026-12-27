import {
    IsNotEmpty,
    IsString,
    MaxLength,
    NotContains,
} from 'class-validator';
import type { CreateMessageRequest } from '@tripcollab/shared';

export class CreateMessageDto implements CreateMessageRequest {
    @IsString()
    @IsNotEmpty()
    @MaxLength(2000)
    @NotContains('\u0000')
    content!: string
}
