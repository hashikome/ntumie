import type { ChangeHubRoleRequest, HubMemberRole, InviteToHubRequest } from "@ntumie/types";
import { IsEmail, IsIn, IsString, MaxLength } from "class-validator";

export class InviteToHubDto implements InviteToHubRequest {
  @IsEmail()
  @MaxLength(255)
  email: string;

  @IsString()
  @IsIn(["manager", "editor"])
  role: HubMemberRole;
}

export class ChangeHubRoleDto implements ChangeHubRoleRequest {
  @IsString()
  @IsIn(["manager", "editor"])
  role: HubMemberRole;
}
