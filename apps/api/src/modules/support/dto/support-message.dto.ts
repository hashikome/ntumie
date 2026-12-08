import { IsEmail, IsOptional, IsString, Length, MaxLength } from "class-validator";

export class SupportMessageDto {
  /** Where the answer goes; required signed out, ignored signed in (the account's email is used). */
  @IsOptional()
  @IsEmail()
  @MaxLength(254)
  email?: string;

  @IsString()
  @Length(1, 2000)
  message: string;
}
