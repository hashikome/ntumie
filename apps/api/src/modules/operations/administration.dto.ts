import { IsIn, IsInt, IsString, IsUUID, MaxLength, Min, MinLength } from "class-validator";

class VersionDto {
  @IsUUID() operationId!: string;
  @IsInt() @Min(0) version!: number;
}
export class InviteDto {
  @IsUUID() operationId!: string;
  @IsString() @MaxLength(254) email!: string;
  @IsIn(["manager", "moderator"]) role!: "manager" | "moderator";
}
export class InviteCommandDto extends VersionDto {
  @IsIn(["resend", "cancel"]) action!: "resend" | "cancel";
}
export class TeamRoleDto extends VersionDto {
  @IsIn(["manager", "moderator"]) role!: "manager" | "moderator";
}
/** Remove's reason, written by the team member: kept with the action, never logged. */
export class TeamRemoveDto extends VersionDto {
  @IsString() @MinLength(1) @MaxLength(500) reason!: string;
}
