import { type HubSort, hubSorts, maxSearchLength } from "@ntumie/types";
import { Transform } from "class-transformer";
import { IsIn, IsOptional, IsString, MaxLength } from "class-validator";
import { CursorQueryDto } from "../../../common/dto/cursor-query.dto";

// A hub's collections, a page at a time, most recently updated first or by name, narrowed by Find.
export class HubCollectionsQueryDto extends CursorQueryDto {
  @IsOptional()
  @IsIn(hubSorts)
  sort?: HubSort;

  /** Find's words: the collections whose title or description holds them (longer text is cut). */
  @IsOptional()
  @IsString()
  @Transform(({ value }) => (typeof value === "string" ? value.slice(0, maxSearchLength) : value))
  @MaxLength(maxSearchLength)
  q?: string;
}
