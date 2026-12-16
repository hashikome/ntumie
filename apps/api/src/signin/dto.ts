import {
  IsEmail,
  IsObject,
  IsOptional,
  IsString,
  Length,
  Matches,
  MaxLength,
} from "class-validator";

export class EmailDto {
  @IsEmail()
  @MaxLength(254)
  email: string;
}

export class PasswordDto {
  @IsString()
  @Length(1, 1024)
  password: string;
}

export class CodeDto {
  @IsString()
  @Matches(/^\s*\d{6}\s*$/)
  code: string;
}

export class PasskeyDto {
  @IsObject()
  credential: Record<string, unknown>;

  /** A new passkey's name, as the device describes itself ("Chrome on macOS"). */
  @IsOptional()
  @IsString()
  @Length(1, 100)
  name?: string;
}

/**
 * Names, when the card asks for them. An invitation's card asks before the code, so sign-up
 * carries them and the set-up card doesn't ask again.
 */
export class NamesDto {
  @IsOptional()
  @IsString()
  @Length(1, 200)
  givenName?: string;

  @IsOptional()
  @IsString()
  @Length(1, 200)
  familyName?: string;
}

export class SignUpDto extends NamesDto {
  @IsEmail()
  @MaxLength(254)
  email: string;
}

export class SetupPasswordDto extends NamesDto {
  @IsString()
  @Length(1, 1024)
  password: string;
}

export class ResetCheckDto {
  @IsString()
  @Length(1, 4096)
  token: string;
}

export class ResetCompleteDto extends ResetCheckDto {
  @IsString()
  @Length(1, 1024)
  password: string;
}

export class ChangeNamesDto {
  @IsString()
  @Length(1, 200)
  givenName: string;

  @IsString()
  @Length(1, 200)
  familyName: string;
}

export class NewPasskeyDto {
  @IsObject()
  credential: Record<string, unknown>;

  /** The device's own description ("Chrome on macOS"), the passkey's name. */
  @IsString()
  @Length(1, 100)
  name: string;
}

export class PasskeyIdDto {
  @IsString()
  @Matches(/^[\w-]{1,64}$/)
  id: string;
}

export class AuthenticatorBeginDto {
  /** Replacing one: the code the current app shows. */
  @IsOptional()
  @Matches(/^\s*\d{6}\s*$/)
  currentCode?: string;
}

export class EmailCodeDto extends CodeDto {
  /** The new address the code was sent to. */
  @IsEmail()
  @MaxLength(254)
  email: string;
}
