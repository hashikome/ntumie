import type { SetSubscriptionRequest, Visibility } from "@ntumie/types";
import { IsBoolean, IsIn, IsOptional, IsString, IsUUID, MaxLength } from "class-validator";
import { CursorQueryDto } from "../../../common/dto/cursor-query.dto";
import { visibilities } from "./visibility";

/** Manage › Collections: words of a title or its owner's name, a visibility, a page at a time. */
export class ManageCollectionsQueryDto extends CursorQueryDto {
  @IsOptional() @IsString() @MaxLength(200) q?: string;
  @IsOptional() @IsIn(visibilities) visibility?: Visibility;
}

/** Manage › Access: the whole hub, or one of its collections. */
export class HubAccessQueryDto {
  @IsOptional() @IsUUID() collectionId?: string;
}

/** Manage › Comments: words to search, one collection or all, one state or all, a page at a time. */
export class HubCommentsQueryDto extends CursorQueryDto {
  @IsOptional() @IsUUID() collectionId?: string;
  @IsOptional() @IsIn(["all", "waiting", "answered", "hidden"]) state?:
    | "all"
    | "waiting"
    | "answered"
    | "hidden";
  @IsOptional() @IsString() @MaxLength(200) q?: string;
}

/** Mute a subscription, or turn its updates back on. */
export class SetSubscriptionDto implements SetSubscriptionRequest {
  @IsBoolean() muted!: boolean;
}
