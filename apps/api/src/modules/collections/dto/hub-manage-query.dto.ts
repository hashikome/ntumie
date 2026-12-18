import type { SetSubscriptionRequest } from "@ntumie/types";
import { IsBoolean, IsIn, IsOptional, IsUUID } from "class-validator";
import { CursorQueryDto } from "../../../common/dto/cursor-query.dto";

/** Manage › Access: the whole hub, or one of its collections. */
export class HubAccessQueryDto {
  @IsOptional() @IsUUID() collectionId?: string;
}

/** Manage › Comments: one collection or all, one state or all, a page at a time. */
export class HubCommentsQueryDto extends CursorQueryDto {
  @IsOptional() @IsUUID() collectionId?: string;
  @IsOptional() @IsIn(["all", "waiting", "answered", "hidden"]) state?:
    | "all"
    | "waiting"
    | "answered"
    | "hidden";
}

/** Mute a subscription, or turn its updates back on. */
export class SetSubscriptionDto implements SetSubscriptionRequest {
  @IsBoolean() muted!: boolean;
}
