import {
  type CaptureLink,
  type CaptureRequest,
  maxNoteLength,
  maxTagLength,
  maxTags,
  type Visibility,
} from "@ntumie/types";
import { Type } from "class-transformer";
import {
  ArrayMaxSize,
  IsArray,
  IsDefined,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUrl,
  IsUUID,
  Matches,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from "class-validator";
import { visibilities } from "./visibility";

export class CaptureLinkDto implements CaptureLink {
  @IsUrl({
    require_protocol: true,
    protocols: ["http", "https"],
    require_valid_protocol: true,
    disallow_auth: true,
    // Whether the host is public is decided by publicLinkUrl (link_not_public).
    require_tld: false,
  })
  @MaxLength(2048)
  url: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(maxTags)
  @IsString({ each: true })
  @MaxLength(maxTagLength, { each: true })
  tags?: string[];

  @IsOptional()
  @IsString()
  @MaxLength(maxNoteLength)
  note?: string;
}

export class CaptureDto implements CaptureRequest {
  @IsOptional() @IsIn(visibilities) visibility?: Visibility;
  @IsInt()
  @Min(1)
  startedAt: number;

  @IsUUID()
  operationId: string;

  // One link per save; many links are what import is for.
  @IsDefined()
  @ValidateNested()
  @Type(() => CaptureLinkDto)
  link: CaptureLinkDto;

  @IsOptional()
  @IsUUID()
  sectionId?: string;

  @IsString()
  @MaxLength(36)
  destination: string;

  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(255)
  collectionTitle?: string;

  @IsOptional()
  @IsString()
  @Matches(/\S/)
  @MaxLength(255)
  newSectionTitle?: string;
}
