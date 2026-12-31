import { Type } from 'class-transformer';
import {
    IsInt,
    IsOptional,
    IsUUID,
    Max,
    Min,
    Validate,
    ValidatorConstraint,
} from 'class-validator';
import type {
    ValidationArguments,
    ValidatorConstraintInterface,
} from 'class-validator';

@ValidatorConstraint({ name: 'cursorExclusive' })
class CursorExclusiveConstraint implements ValidatorConstraintInterface {
    validate(_value: unknown, args: ValidationArguments): boolean {
        const query = args.object as GetMessagesQueryDto;
        if (query.after && query.before)
            return false;
        return true;
    }
}

export class GetMessagesQueryDto {
    @IsOptional()
    @Type(() => Number)
    @IsInt()
    @Min(1)
    @Max(100)
    limit: number = 50;

    @IsOptional()
    @IsUUID()
    @Validate(CursorExclusiveConstraint)
    before?: string;

    @IsOptional()
    @IsUUID()
    after?: string;
}
