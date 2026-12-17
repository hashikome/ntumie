import type { OperationCommand } from "@ntumie/types";
import { maxReasonLength, type OperationAction, operationActions } from "@ntumie/types";
import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
  MinLength,
} from "class-validator";
import { CursorQueryDto } from "../../common/dto/cursor-query.dto";
export class OperationDto implements OperationCommand {
  @IsIn(operationActions) action!: OperationAction;
  @IsUUID() targetId!: string;
  @IsString() @MinLength(1) @MaxLength(maxReasonLength) reason!: string;
  @IsInt() @Min(0) version!: number;
  @IsUUID() operationId!: string;
  @IsOptional() @IsUUID() toUserId?: string;
}
// Accounts are found the way people know them: a name, username, email, hub handle or ID.
export class AccountListQueryDto extends CursorQueryDto {
  @IsOptional() @IsString() @MaxLength(254) q?: string;
}
/** A hub's ID, name, handle, or its owner's name or username. */
export class HubsQueryDto extends CursorQueryDto {
  @IsOptional() @IsString() @MaxLength(200) q?: string;
}
/** A pasted link or a collection ID. */
export class HoldsQueryDto extends CursorQueryDto {
  @IsOptional() @IsString() @MaxLength(2048) q?: string;
}
