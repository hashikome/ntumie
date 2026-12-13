import { type CreateCollectionRequest, maxDescriptionLength, type Visibility } from "@ntumie/types";
import { IsIn, IsOptional, IsString, MaxLength, MinLength } from "class-validator";
import { visibilities } from "./visibility";

export class CreateCollectionDto implements CreateCollectionRequest {
  @IsString()
  @MinLength(1)
  @MaxLength(255)
  title: string;

  @IsOptional()
  @IsString()
  @MaxLength(maxDescriptionLength)
  description?: string;

  @IsOptional()
  @IsIn(visibilities)
  visibility?: Visibility;
}
