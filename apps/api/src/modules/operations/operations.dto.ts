import type {
  IdentityCheckRequest,
  OperationCommand,
  OperatorAccount,
  TeamRole,
} from "@ntumie/types";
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
/** Verify identity: the answers support has (at least one; an unanswered one counts as wrong), and the reason. */
export class IdentityCheckDto implements IdentityCheckRequest {
  @IsOptional() @IsString() @MaxLength(200) privateCollection?: string;
  @IsOptional() @IsString() @MaxLength(254) sharedWith?: string;
  @IsOptional() @IsString() @MaxLength(2048) link?: string;
  @IsString() @MinLength(1) @MaxLength(maxReasonLength) reason!: string;
}
// Accounts are found the way people know them: a name, username, email, hub handle or ID.
export class AccountListQueryDto extends CursorQueryDto {
  @IsOptional() @IsString() @MaxLength(254) q?: string;
  /** A team role, or `none` for accounts not on the team. */
  @IsOptional() @IsIn(["admin", "manager", "moderator", "none"]) role?: TeamRole | "none";
  @IsOptional()
  @IsIn(["active", "suspended", "deactivated", "leaving"])
  state?: OperatorAccount["state"];
}
/** A hub's ID, name, handle, or its owner's name or username. */
export class HubsQueryDto extends CursorQueryDto {
  @IsOptional() @IsString() @MaxLength(200) q?: string;
  @IsOptional() @IsIn(["public", "held", "closed"]) state?: "public" | "held" | "closed";
}
/** A pasted link or a collection ID, or words of a held collection's title, hub or reason. */
export class HoldsQueryDto extends CursorQueryDto {
  @IsOptional() @IsString() @MaxLength(2048) q?: string;
}
