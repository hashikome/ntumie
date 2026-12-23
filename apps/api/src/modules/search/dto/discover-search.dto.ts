import { maxSearchLength } from "@ntumie/types";
import { Transform } from "class-transformer";
import { IsIn, IsOptional, IsString, MaxLength } from "class-validator";
import { CursorQueryDto } from "../../../common/dto/cursor-query.dto";

export class DiscoverSearchQueryDto extends CursorQueryDto {
  /** The search text (longer text is cut, never rejected). */
  @IsString()
  @Transform(({ value }) => (typeof value === "string" ? value.slice(0, maxSearchLength) : value))
  @MaxLength(maxSearchLength)
  q!: string;

  /** Everything (hubs preview and collections) or the full list of hubs. */
  @IsOptional()
  @IsIn(["all", "hubs"])
  scope?: "all" | "hubs";
}

export class HubSearchQueryDto {
  /** The search text (longer text is cut, never rejected). */
  @IsString()
  @Transform(({ value }) => (typeof value === "string" ? value.slice(0, maxSearchLength) : value))
  @MaxLength(maxSearchLength)
  q!: string;
}
