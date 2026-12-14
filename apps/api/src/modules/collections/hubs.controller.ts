import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { CurrentUser } from "src/common/decorators/current-user.decorator";
import { AuthGuard } from "src/common/guards/auth.guard";
import { OptionalAuthGuard } from "src/common/guards/optional-auth.guard";
import type { AuthUser } from "src/common/interfaces/auth-user.interface";
import { apiOk } from "src/common/utils/response.util";
import { CursorQueryDto } from "../../common/dto/cursor-query.dto";
import { HubsService } from "../hubs/hubs.service";
import { CollectionsService } from "./collections.service";
import { HandleAvailabilityDto } from "./dto/handle-availability.dto";
import { HubCollectionsQueryDto } from "./dto/hub-collections-query.dto";
import { StartHubDto } from "./dto/start-hub.dto";
import { UpdateHubDto } from "./dto/update-hub.dto";
import { HubManageService } from "./hub-manage.service";
import { StartHubService } from "./start-hub.service";

@ApiTags("hubs")
@Controller("api/v1/hubs")
export class HubsController {
  constructor(
    private readonly collectionsService: CollectionsService,
    private readonly startHub: StartHubService,
    private readonly hubs: HubsService,
    private readonly manage: HubManageService,
  ) {}

  // Start a hub: the hub and its first collection together.
  @UseGuards(AuthGuard)
  @Post()
  async start(@CurrentUser() user: AuthUser, @Body() dto: StartHubDto) {
    return apiOk(await this.startHub.start(user, dto));
  }

  // Handle → hub-page resolution (backs the web's /@handle URLs). Literal
  // segment, so it is declared before the :hubId parameter route.
  @Get("by-handle/:handle")
  async getHubPageByHandle(
    @Param("handle") handle: string,
    @Query() query: HubCollectionsQueryDto,
  ) {
    const data = await this.collectionsService.getHubPageByHandle(handle, query);
    return apiOk({ hub: data.hub, collections: data.collections }, data.meta);
  }

  // A hub's page as visitors see it: its profile and its public collections (for everyone, also
  // while it has none).
  @Get(":hubId")
  async getHubPage(
    @Param("hubId", new ParseUUIDPipe()) hubId: string,
    @Query() query: HubCollectionsQueryDto,
  ) {
    const data = await this.collectionsService.getHubPage(hubId, query);
    return apiOk({ hub: data.hub, collections: data.collections }, data.meta);
  }

  // Manage › Hub › Profile: the hub's profile, and changing it (the handle is its owner's).
  @UseGuards(AuthGuard)
  @Get(":hubId/profile")
  async profile(@Param("hubId", new ParseUUIDPipe()) hubId: string, @CurrentUser() user: AuthUser) {
    return apiOk(await this.hubs.profile(hubId, user.userId));
  }

  @UseGuards(AuthGuard)
  @Patch(":hubId")
  async update(
    @Param("hubId", new ParseUUIDPipe()) hubId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: UpdateHubDto,
  ) {
    return apiOk(await this.hubs.update(hubId, user.userId, dto));
  }

  @UseGuards(AuthGuard)
  @Get(":hubId/handle-availability")
  async handleAvailability(
    @Param("hubId", new ParseUUIDPipe()) hubId: string,
    @CurrentUser() user: AuthUser,
    @Query() query: HandleAvailabilityDto,
  ) {
    return apiOk(await this.hubs.handleAvailability(hubId, user.userId, query.handle));
  }

  // Manage › Overview and Manage › Collections, for the hub's people.
  @UseGuards(AuthGuard)
  @Get(":hubId/manage/overview")
  async overview(
    @Param("hubId", new ParseUUIDPipe()) hubId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return apiOk(await this.manage.overview(hubId, user.userId));
  }

  @UseGuards(AuthGuard)
  @Get(":hubId/manage/collections")
  async manageCollections(
    @Param("hubId", new ParseUUIDPipe()) hubId: string,
    @CurrentUser() user: AuthUser,
    @Query() query: CursorQueryDto,
  ) {
    const { data, nextCursor } = await this.manage.collections(hubId, user.userId, query);
    return apiOk(data, { nextCursor });
  }

  // Hub collection list: members see all; others see the public subset.
  @UseGuards(OptionalAuthGuard)
  @Get(":hubId/collections")
  async listHubCollections(
    @Param("hubId", new ParseUUIDPipe()) hubId: string,
    @CurrentUser() user: AuthUser | null,
    @Query() query: HubCollectionsQueryDto,
  ) {
    const data = await this.collectionsService.listHubCollections(hubId, user, query);
    return apiOk(data.items, data.meta);
  }
}
