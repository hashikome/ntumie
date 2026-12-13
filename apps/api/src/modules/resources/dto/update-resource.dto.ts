import { maxNoteLength, maxTagLength, maxTags, type UpdateResourceRequest } from "@ntumie/types";
import {
  ArrayMaxSize,
  IsArray,
  IsInt,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  ValidateIf,
} from "class-validator";

// Only what people add to an item is editable (tags, position, section context). What belongs
// to it — a link's address and resolved title, a reference's target, a
// heading's text — is fixed: to change it, remove the item and add it again.
export class UpdateResourceDto implements UpdateResourceRequest {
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
