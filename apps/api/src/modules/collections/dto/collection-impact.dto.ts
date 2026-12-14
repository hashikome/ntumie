import type { CollectionImpactRequest } from "@ntumie/types";
import { IsBoolean, IsOptional, Matches } from "class-validator";

export class CollectionImpactDto implements CollectionImpactRequest {
  @IsOptional()
  @Matches(/^[a-f0-9]{64}$/)
  impactToken?: string;

  @IsOptional()
  @IsBoolean()
  withHub?: boolean;
}
