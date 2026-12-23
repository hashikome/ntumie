import { ApiPropertyOptional } from "@nestjs/swagger";
import type { DataExportRequest } from "@ntumie/types";
import { IsOptional, IsString, MaxLength } from "class-validator";

export class DataExportDto implements DataExportRequest {
  @ApiPropertyOptional({
    description: "The browser's zone, when the person's setting is Automatic",
  })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  timeZone?: string;
}
