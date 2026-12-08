import { IsEmail, IsIn, IsOptional, IsString, Length, MaxLength } from "class-validator";

export class SupportMessageDto {
  /** Contact support (an answer is expected) or feedback (an idea; a reply only if asked for). */
  @IsOptional()
  @IsIn(["support", "feedback"])
  kind?: "support" | "feedback";

  /** Where an answer goes; signed out, required for support and optional for feedback; signed in,
   * the account's email is used. */
  @IsOptional()
  @IsEmail()
  @MaxLength(254)
  email?: string;

  @IsString()
  @Length(1, 2000)
  message: string;
}
