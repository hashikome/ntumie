import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  UseGuards,
} from "@nestjs/common";
import type { Request } from "express";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { AuthGuard } from "../../common/guards/auth.guard";
import { OptionalAuthGuard } from "../../common/guards/optional-auth.guard";
import type { AuthUser } from "../../common/interfaces/auth-user.interface";
import { linkKeyFrom } from "../../common/utils/link-key.util";
import { apiOk } from "../../common/utils/response.util";
import { ClickBeaconDto, HubAnalyticsQueryDto, ViewBeaconDto } from "./dto/reading.dto";
import { ReadingService } from "./reading.service";

// Reading counts: a reader's view and click beacons (a link-only reader sends the key, which is
// never stored), and Manage › Analytics for those who run the hub.
@Controller("api/v1")
export class ReadingController {
  constructor(private readonly reading: ReadingService) {}

  @Post("collections/:id/views")
  @HttpCode(200)
  @UseGuards(OptionalAuthGuard)
  async view(
    @Param("id", ParseUUIDPipe) id: string,
    @Body() body: ViewBeaconDto,
    @CurrentUser() viewer: AuthUser | null,
    @Req() req: Request,
    @Headers("x-link-key") headerKey?: string,
  ) {
    return apiOk(
      await this.reading.recordView(
        id,
        body.eventId,
        body.source,
        viewer,
        linkKeyFrom(headerKey, req),
      ),
    );
  }

  @Post("resources/:id/clicks")
  @HttpCode(200)
  @UseGuards(OptionalAuthGuard)
  async click(
    @Param("id", ParseUUIDPipe) id: string,
    @Body() body: ClickBeaconDto,
    @CurrentUser() viewer: AuthUser | null,
    @Req() req: Request,
    @Headers("x-link-key") headerKey?: string,
  ) {
    return apiOk(
      await this.reading.recordClick(id, body.eventId, viewer, linkKeyFrom(headerKey, req)),
    );
  }

  @Get("hubs/:hubId/analytics")
  @UseGuards(AuthGuard)
  async hub(
    @Param("hubId", ParseUUIDPipe) hubId: string,
    @Query() query: HubAnalyticsQueryDto,
    @CurrentUser() user: AuthUser,
  ) {
    return apiOk(await this.reading.hub(hubId, user, query));
  }
}
