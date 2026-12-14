import { type StartHubRequest, type Visibility } from "@ntumie/types";
import { Type } from "class-transformer";
import {
  IsDefined,
  IsIn,
  IsOptional,
  IsString,
  IsUrl,
  Matches,
  MaxLength,
  ValidateNested,
} from "class-validator";
import { visibilities } from "./visibility";

export class FirstCollectionDto {
  // The same address rules as Save a link's (CaptureLinkDto); publicLinkUrl decides the host.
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
  @IsString()
  @MaxLength(255)
  title?: string;

  @IsOptional()
  @IsIn(visibilities)
  visibility?: Visibility;
}

export class StartHubDto implements StartHubRequest {
  // At most maxHubNameLength once trimmed (StartHubService).
  @IsString()
  @Matches(/\S/)
  @MaxLength(255)
  name: string;

  @IsDefined()
  @ValidateNested()
  @Type(() => FirstCollectionDto)
  firstCollection: FirstCollectionDto;
}
