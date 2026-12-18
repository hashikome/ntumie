import {
  type NotificationSettingsUpdate,
  type NotificationSwitch,
  notificationSwitches,
} from "@ntumie/types";
import { Type } from "class-transformer";
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsOptional,
  IsUUID,
  ValidateNested,
} from "class-validator";

class HubSwitchDto {
  @IsUUID() hubId!: string;
  @IsBoolean() muted!: boolean;
}

export class NotificationSettingsDto implements NotificationSettingsUpdate {
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(notificationSwitches.length)
  @IsIn(notificationSwitches, { each: true })
  off?: NotificationSwitch[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(500)
  @ValidateNested({ each: true })
  @Type(() => HubSwitchDto)
  hubs?: HubSwitchDto[];
}
