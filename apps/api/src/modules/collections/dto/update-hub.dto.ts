import type { UpdateHubRequest } from "@ntumie/types";
import { Equals, IsOptional, IsString, Matches, MaxLength, MinLength } from "class-validator";

// The caps on a hub's name and description apply only to a value that changes (HubsService), so
// these bounds are the request's size, not the product's limits.
export class UpdateHubDto implements UpdateHubRequest {
  @IsOptional()
  @IsString()
  @MaxLength(255)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(5000)
  description?: string;

  // Format is checked again in the service and by a DB CHECK constraint.
  @IsOptional()
  @IsString()
  @Matches(/^[a-z0-9]+(-[a-z0-9]+)*$/)
  @MinLength(3)
  @MaxLength(60)
  handle?: string;

  @IsOptional()
  @Equals(true)
  shuffle?: true;
}
