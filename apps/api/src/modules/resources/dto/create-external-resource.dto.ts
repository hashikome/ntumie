import {
  type CreateExternalResourceRequest,
  maxNoteLength,
  maxTagLength,
  maxTags,
} from "@ntumie/types";
import {
  ArrayMaxSize,
  IsArray,
  IsInt,
  IsOptional,
  IsString,
  IsUrl,
  MaxLength,
  Min,
} from "class-validator";

// A link's title is resolved from its page by the server, never an input.
export class CreateExternalResourceDto implements CreateExternalResourceRequest {
  // Whether the host is public is decided by publicLinkUrl (link_not_public).
  @IsUrl({
    require_protocol: true,
    protocols: ["http", "https"],
    require_valid_protocol: true,
    disallow_auth: true,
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

  @IsInt()
  @Min(0)
  position: number;
}
