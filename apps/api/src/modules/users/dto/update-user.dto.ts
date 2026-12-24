import type { ProfilePictureRequest, UpdateProfileRequest } from "@ntumie/types";
import { Transform } from "class-transformer";
import {
  IsIn,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
  ValidateIf,
} from "class-validator";
import { normalizeUsername, USERNAME_MAX, USERNAME_MIN } from "../username";

// Identity fields (user UUID and email) are deliberately absent. The global
// validation pipe rejects them instead of silently accepting a partial update.
export class UpdateUserDto implements UpdateProfileRequest {
  @Transform(({ value }) => (typeof value === "string" ? normalizeUsername(value) : value))
  @ValidateIf((_object, value) => value !== undefined)
  @IsString()
  @Matches(/^[a-z0-9]+(-[a-z0-9]+)*$/)
  @MinLength(USERNAME_MIN)
  @MaxLength(USERNAME_MAX)
  username?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  timeZone?: string | null;

  // How the person is seen beside what they write; a hub has its own name.
  @IsOptional()
  @IsString()
  @MaxLength(255)
  displayName?: string;
}

export class ProfilePictureDto implements ProfilePictureRequest {
  @IsIn(["shuffle", "gravatar"])
  use!: ProfilePictureRequest["use"];
}
