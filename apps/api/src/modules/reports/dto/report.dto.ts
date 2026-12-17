import {
  type CreateReportRequest,
  maxReportDetails,
  type ReportKind,
  type ReportReason,
  reportReasons,
} from "@ntumie/types";
import { IsIn, IsOptional, IsString, IsUUID, MaxLength } from "class-validator";

export class ReportDto implements CreateReportRequest {
  @IsIn(["collection", "hub", "comment"]) kind!: ReportKind;
  @IsUUID() targetId!: string;
  @IsIn(reportReasons) reason!: ReportReason;
  @IsOptional() @IsString() @MaxLength(maxReportDetails) details?: string;
  /** A link-only collection's key, when that's how the reader opened it. */
  @IsOptional() @IsString() @MaxLength(200) linkKey?: string;
}
