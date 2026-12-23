import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import type { DocumentExportRequest, DocumentFormat } from "@ntumie/types";
import { IsIn, IsOptional, IsString, IsUUID, MaxLength } from "class-validator";
import { DOCUMENT_FORMATS } from "../export-document";

export class DocumentExportDto implements DocumentExportRequest {
  @ApiProperty()
  @IsUUID()
  collectionId!: string;

  @ApiProperty({ enum: DOCUMENT_FORMATS })
  @IsIn(DOCUMENT_FORMATS)
  format!: DocumentFormat;

  @ApiPropertyOptional({
    description: "The browser's zone, when the person's setting is Automatic",
  })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  timeZone?: string;
}
