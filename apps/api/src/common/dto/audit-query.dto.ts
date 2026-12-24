import { type AuditKind, auditKindKeys } from "@ntumie/types";
import { IsIn, IsISO8601, IsOptional, IsString, IsUUID, Matches, MaxLength } from "class-validator";
import { CursorQueryDto } from "./cursor-query.dto";

export class AuditLogQueryDto extends CursorQueryDto {
  @IsOptional() @IsString() @MaxLength(48) action?: string;
  @IsOptional() @IsIn(auditKindKeys) kind?: AuditKind;
  @IsOptional() @IsString() @MaxLength(200) q?: string;
  // Routine reads are left out unless asked for; the Manage page never asks.
  @IsOptional() @IsIn(["reads"]) include?: "reads";
  // Lookup inputs only. Responses and subsequent pages carry resolved full IDs.
  @IsOptional() @IsString() @MaxLength(64) @Matches(/^[a-zA-Z0-9_-]+$/) actor?: string;
  @IsOptional() @IsString() @MaxLength(64) @Matches(/^@?[a-zA-Z0-9_-]+$/) hub?: string;
  @IsOptional() @IsUUID() targetId?: string;
  // An event's own address: the first page starts at it (inclusive), so it can be opened in place.
  @IsOptional() @IsUUID() at?: string;
  @IsOptional() @IsISO8601() from?: string;
  @IsOptional() @IsISO8601() to?: string;
}
