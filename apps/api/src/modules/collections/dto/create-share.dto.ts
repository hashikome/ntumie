import { type CreateShareRequest, maxShareEmails, maxShareMessageLength } from "@ntumie/types";
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsEmail,
  IsIn,
  IsOptional,
  IsString,
  MaxLength,
} from "class-validator";

export class CreateShareDto implements CreateShareRequest {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(maxShareEmails)
  @IsEmail({}, { each: true })
  @MaxLength(255, { each: true })
  emails: string[];

  @IsOptional()
  @IsString()
  @IsIn(["viewer", "contributor"])
  role?: "viewer" | "contributor";

  @IsOptional()
  @IsString()
  @MaxLength(maxShareMessageLength)
  message?: string;
}

export class UpdateShareDto {
  @IsString()
  @IsIn(["viewer", "contributor"])
  role: "viewer" | "contributor";
}

export class AcceptInvitationDto {
  @IsString()
  @MaxLength(64)
  token: string;
}
