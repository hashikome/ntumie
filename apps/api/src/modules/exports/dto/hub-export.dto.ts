import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import type { HubExportFormat, HubExportRequest } from "@ntumie/types";
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
} from "class-validator";
import { HUB_EXPORT_FORMATS } from "../export-document";

export class HubExportDto implements HubExportRequest {
  @ApiProperty()
  @IsUUID()
  hubId!: string;

  @ApiProperty({ enum: HUB_EXPORT_FORMATS })
  @IsIn(HUB_EXPORT_FORMATS)
  format!: HubExportFormat;

  @ApiPropertyOptional({
    type: [String],
    description: "Collections of the hub; all of them when left out",
  })
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(5000)
  @IsUUID("all", { each: true })
  collectionIds?: string[];

  @ApiPropertyOptional({
    default: false,
    description: "Also the collections they reference that you can open, one level",
  })
  @IsOptional()
  @IsBoolean()
  refs?: boolean;

  @ApiPropertyOptional({
    description: "The browser's zone, when the person's setting is Automatic",
  })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  timeZone?: string;
}
