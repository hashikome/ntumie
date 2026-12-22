import {
  type AnalyticsPeriod,
  analyticsPeriods,
  type ViewSource,
  viewSources,
} from "@ntumie/types";
import { Type } from "class-transformer";
import { IsIn, IsOptional, IsUUID } from "class-validator";

/** A view beacon: sent once the collection page is visible; its event id makes a retry count once. */
export class ViewBeaconDto {
  @IsUUID()
  eventId!: string;

  @IsIn(viewSources)
  source!: ViewSource;
}

/** A click beacon: sent as the reader opens a link, which stays direct. */
export class ClickBeaconDto {
  @IsUUID()
  eventId!: string;
}

export class HubAnalyticsQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsIn(analyticsPeriods)
  period?: AnalyticsPeriod;

  @IsOptional()
  @IsUUID()
  collection?: string;
}
