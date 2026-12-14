import { type HubSort, hubSorts } from "@ntumie/types";
import { IsIn, IsOptional } from "class-validator";
import { CursorQueryDto } from "../../../common/dto/cursor-query.dto";

// A hub's collections, a page at a time, most recently updated first or by name.
export class HubCollectionsQueryDto extends CursorQueryDto {
  @IsOptional()
  @IsIn(hubSorts)
  sort?: HubSort;
}
