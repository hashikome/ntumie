import { Body, Controller, Get, HttpCode, Patch, Post, Query, UseGuards } from "@nestjs/common";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { appError } from "../../common/errors/app-exception";
import { AuthGuard } from "../../common/guards/auth.guard";
import type { AuthUser } from "../../common/interfaces/auth-user.interface";
import { readTimeIdCursor, timeIdCursor } from "../../common/utils/cursor.util";
import { apiOk } from "../../common/utils/response.util";
import { NotificationSettingsDto } from "./dto/notification-settings.dto";
import { NotificationsService } from "./notifications.service";

// The signed-in person's notifications, newest first, a page at a time; Seen, which resets the
// badge; and Settings › Notifications.
@UseGuards(AuthGuard)
@Controller("api/v1/notifications")
export class NotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  @Get()
  async list(@CurrentUser() user: AuthUser, @Query("cursor") cursor?: string) {
    const after = cursor ? readTimeIdCursor(cursor) : undefined;
    if (after === null) throw appError("bad_request");
    const { items, next } = await this.notifications.list(user, after);
    return apiOk(items, { nextCursor: next ? timeIdCursor(next) : null });
  }

  // Settings › Notifications.
  @Get("settings")
  async settings(@CurrentUser() user: AuthUser) {
    return apiOk(await this.notifications.settings(user));
  }

  @Patch("settings")
  async updateSettings(@CurrentUser() user: AuthUser, @Body() dto: NotificationSettingsDto) {
    return apiOk(await this.notifications.updateSettings(user, dto));
  }

  @Post("seen")
  @HttpCode(200)
  async seen(@CurrentUser() user: AuthUser) {
    return apiOk(await this.notifications.seen(user));
  }
}
