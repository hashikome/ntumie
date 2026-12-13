import { maxDescriptionLength, type UpdateCollectionRequest, type Visibility } from "@ntumie/types";
import { IsIn, IsInt, IsOptional, IsString, MaxLength, Min, MinLength } from "class-validator";
import { visibilities } from "./visibility";

export class UpdateCollectionDto implements UpdateCollectionRequest {
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(255)
  title?: string;

  @IsOptional()
  @IsString()
  @MaxLength(maxDescriptionLength)
  description?: string;

  @IsOptional()
  @IsIn(visibilities)
  visibility?: Visibility;

  @IsInt()
  @Min(1)
  version: number;
}
