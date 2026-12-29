
import { Transform } from 'class-transformer';
import {
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
} from 'class-validator';

// Local time: HH:mm, from 00:00 to 23:59.
const LOCAL_TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

export class AdoptProposalDto {
  @IsUUID()
  itineraryDayId!: string;

  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @IsNotEmpty()
  @MaxLength(160)
  title!: string;

  @IsString()
  @Matches(LOCAL_TIME)
  startTime!: string;

  @IsOptional()
  @IsString()
  @Matches(LOCAL_TIME)
  endTime?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  location?: string | null;

  @IsOptional()
  @IsString()
  description?: string | null;
}
