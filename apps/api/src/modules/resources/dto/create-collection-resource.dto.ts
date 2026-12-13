import {
  type CreateCollectionResourceRequest,
  type CreateHeadingResourceRequest,
  maxTagLength,
  maxTags,
} from "@ntumie/types";
import {
  ArrayMaxSize,
  IsArray,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  Min,
  ValidateIf,
} from "class-validator";

export class CreateHeadingResourceDto implements CreateHeadingResourceRequest {
  @IsString()
  @Matches(/\S/)
  @MaxLength(255)
  title: string;

  @ValidateIf((_object, value) => value !== undefined)
  @IsString()
  @MaxLength(500)
  description?: string;

  // Both or neither: without them the section starts empty at the end.
  @ValidateIf((_object, value) => value !== undefined)
  @IsUUID()
  firstItemId?: string;

  @ValidateIf((_object, value) => value !== undefined)
  @IsInt()
  @Min(1)
  firstItemVersion?: number;
}
// A reference's title is its target collection's title, never an input.
export class CreateCollectionResourceDto implements CreateCollectionResourceRequest {
  @IsUUID()
  linkedCollectionId: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(maxTags)
  @IsString({ each: true })
  @MaxLength(maxTagLength, { each: true })
  tags?: string[];

  @IsInt()
  @Min(0)
  position: number;
}
