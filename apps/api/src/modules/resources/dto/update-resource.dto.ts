import { maxNoteLength, maxTagLength, maxTags, type UpdateResourceRequest } from "@ntumie/types";
import {
  ArrayMaxSize,
  IsArray,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  Min,
  ValidateIf,
} from "class-validator";

// What people add to an item is editable: tags, position, a link's note, and a section's title
// and description. What a link or reference is — its address, resolved title or target — is
// fixed: to change it, remove the item and add it again.
export class UpdateResourceDto implements UpdateResourceRequest {
  // A section's title (headings only).
  @ValidateIf((_object, value) => value !== undefined)
  @IsString()
  @Matches(/\S/)
  @MaxLength(255)
  title?: string;

  @ValidateIf((_object, value) => value !== undefined)
  @IsString()
  @MaxLength(500)
  description?: string;

  // A link's note; an empty string clears it.
  @ValidateIf((_object, value) => value !== undefined)
  @IsString()
  @MaxLength(maxNoteLength)
  note?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(maxTags)
  @IsString({ each: true })
  @MaxLength(maxTagLength, { each: true })
  tags?: string[];

  @IsOptional()
  @IsInt()
  @Min(0)
  position?: number;

  @IsInt()
  @Min(1)
  version: number;
}
