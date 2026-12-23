import { Controller, Get, Query, UseGuards } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { CurrentUser } from "src/common/decorators/current-user.decorator";
import { OptionalAuthGuard } from "src/common/guards/optional-auth.guard";
import type { AuthUser } from "src/common/interfaces/auth-user.interface";
import { apiOk } from "src/common/utils/response.util";
import { DiscoverService } from "./discover.service";
import {
  DiscoverHubsQueryDto,
  DiscoverListQueryDto,
  DiscoverQueryDto,
} from "./dto/discover-query.dto";
import { GuidesQueryDto } from "./dto/guides-query.dto";

// Product-wide public discovery surface: public collections only. A signed-in viewer is used to
// leave out their own hubs and mark what they saved, never to show more.
// Literal routes are declared before any parameter route.
@ApiTags("discover")
@Controller("api/v1/discover")
export class DiscoverController {
  constructor(private readonly discover: DiscoverService) {}

  @Get("guides")
  async guides(@Query() query: GuidesQueryDto) {
    return apiOk(await this.discover.guides(query.limit ?? 3));
  }

  @UseGuards(OptionalAuthGuard)
  @Get("overview")
  async overview(@CurrentUser() user: AuthUser | null) {
    return apiOk(await this.discover.overview(user?.userId));
  }

  @Get("hubs")
  async hubs(@Query() query: DiscoverHubsQueryDto) {
    return apiOk(await this.discover.hubs(query.order ?? "subscribers", query.limit ?? 24));
  }

  @Get("tags")
  async tags(@Query() query: DiscoverListQueryDto) {
    return apiOk(await this.discover.popularTags(query.limit ?? 12));
  }

  @UseGuards(OptionalAuthGuard)
  @Get()
  async list(@Query() query: DiscoverQueryDto, @CurrentUser() user: AuthUser | null) {
    const data = await this.discover.list(
      { order: query.order ?? "newest", tag: query.tag, cursor: query.cursor, limit: query.limit },
      user?.userId,
    );
    return apiOk(data.items, data.meta);
  }
}
