import type {
  ChangeHubRoleRequest,
  DeleteHubRequest,
  HubMemberRole,
  InviteToHubRequest,
  TransferHubRequest,
} from "@ntumie/types";
import { IsEmail, IsIn, IsString, IsUUID, MaxLength } from "class-validator";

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

export class TransferHubDto implements TransferHubRequest {
  @IsUUID()
  toUserId: string;
}

export class DeleteHubDto implements DeleteHubRequest {
  @IsString()
  @MaxLength(61)
  handle: string;
}
