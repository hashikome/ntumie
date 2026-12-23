import {
  type ImportCreateRequest,
  type ImportRevision,
  type ImportRowAction,
  type ImportRowStatus,
  type ImportRowsRequest,
  importRowActions,
  importRowStatuses,
} from "@ntumie/types";
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  Min,
  NotContains,
} from "class-validator";
import { CursorQueryDto } from "../../../common/dto/cursor-query.dto";
import { IMPORT_ROWS } from "../import-parser";

export class CreateImportDto implements ImportCreateRequest {
  @IsUUID() hubId: string;
}
export class ImportHubQuery {
  @IsUUID() hubId: string;
}
export class ImportRevisionDto implements ImportRevision {
  @IsInt() @Min(1) version: number;
}
export class ImportRowsQuery extends CursorQueryDto {
  @IsIn(importRowStatuses) status: ImportRowStatus;
}
export class ImportRowsDto extends ImportRevisionDto implements ImportRowsRequest {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(IMPORT_ROWS)
  @ArrayUnique()
  @IsUUID("all", { each: true })
  rowIds: string[];
  @IsIn(importRowActions) action: ImportRowAction;
  @IsOptional() @IsUUID() collectionId?: string;
  @IsOptional()
  @IsString()
  @NotContains("\0")
  @Matches(/\S/)
  @MaxLength(255)
  newCollection?: string;
  @IsOptional() @IsUUID() sectionId?: string;
  @IsOptional()
  @IsString()
  @NotContains("\0")
  @Matches(/\S/)
  @MaxLength(255)
  newSection?: string;
}
