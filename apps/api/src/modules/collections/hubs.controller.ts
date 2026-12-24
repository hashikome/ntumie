import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  UseGuards,
} from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { CurrentUser } from "src/common/decorators/current-user.decorator";
import { AuthGuard } from "src/common/guards/auth.guard";
import { OptionalAuthGuard } from "src/common/guards/optional-auth.guard";
import { RecentProofGuard } from "src/common/guards/recent-proof.guard";
import type { AuthUser } from "src/common/interfaces/auth-user.interface";
import { apiOk } from "src/common/utils/response.util";
import { CursorQueryDto } from "../../common/dto/cursor-query.dto";
import { HubBlocksService } from "../hubs/hub-blocks.service";
import { HubLifecycleService } from "../hubs/hub-lifecycle.service";
import { HubPeopleService } from "../hubs/hub-people.service";
import { HubSubscriptionsService } from "../hubs/hub-subscriptions.service";
import { HubTransferService } from "../hubs/hub-transfer.service";
import { HubsService } from "../hubs/hubs.service";
import { CollectionsService } from "./collections.service";
import { AcceptInvitationDto } from "./dto/create-share.dto";
import { HandleAvailabilityDto } from "./dto/handle-availability.dto";
import { HubCollectionsQueryDto } from "./dto/hub-collections-query.dto";
import {
  HubAccessQueryDto,
  HubCommentsQueryDto,
  SetSubscriptionDto,
} from "./dto/hub-manage-query.dto";
import {
  ChangeHubRoleDto,
  DeleteHubDto,
  InviteToHubDto,
  TransferHubDto,
} from "./dto/hub-people.dto";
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
    private readonly people: HubPeopleService,
    private readonly lifecycle: HubLifecycleService,
    private readonly transfers: HubTransferService,
    private readonly subscriptions: HubSubscriptionsService,
    private readonly blocks: HubBlocksService,
  ) {}

  // Start a hub: the hub and its first collection together.
  @UseGuards(AuthGuard)
  @Post()
  async start(@CurrentUser() user: AuthUser, @Body() dto: StartHubDto) {
    return apiOk(await this.startHub.start(user, dto));
  }

  // Literal routes, declared before every :hubId route. The invited address's own session accepts an
  // invitation into a hub (its card reads `POST /api/v1/invitations/preview`).
  @UseGuards(AuthGuard)
  @Post("invitations/accept")
  async acceptInvitation(@CurrentUser() user: AuthUser, @Body() dto: AcceptInvitationDto) {
    return apiOk(await this.people.accept(user.userId, dto.token));
  }

  // The manager a transfer names accepts it with their own session and becomes the owner.
  @UseGuards(AuthGuard)
  @Post("transfers/accept")
  async acceptTransfer(@CurrentUser() user: AuthUser, @Body() dto: AcceptInvitationDto) {
    return apiOk(await this.transfers.accept(user.userId, dto.token));
  }

  // Handle → hub-page resolution (backs the web's /@handle URLs). Literal
  // segment, so it is declared before the :hubId parameter route.
  @UseGuards(OptionalAuthGuard)
  @Get("by-handle/:handle")
  async getHubPageByHandle(
    @Param("handle") handle: string,
    @CurrentUser() user: AuthUser | null,
    @Query() query: HubCollectionsQueryDto,
  ) {
    const data = await this.collectionsService.getHubPageByHandle(handle, user, query);
    return apiOk(
      {
        hub: data.hub,
        collections: data.collections,
        state: data.state,
        reportable: data.reportable,
        reportedAt: data.reportedAt,
        subscribed: data.subscribed,
      },
      data.meta,
    );
  }

  // A hub's page as visitors see it: its profile and its public collections (for everyone, also
  // while it has none). A hidden or deleted hub is found only by its people, who see its state.
  @UseGuards(OptionalAuthGuard)
  @Get(":hubId")
  async getHubPage(
    @Param("hubId", new ParseUUIDPipe()) hubId: string,
    @CurrentUser() user: AuthUser | null,
    @Query() query: HubCollectionsQueryDto,
  ) {
    const data = await this.collectionsService.getHubPage(hubId, user, query);
    return apiOk(
      {
        hub: data.hub,
        collections: data.collections,
        state: data.state,
        reportable: data.reportable,
        reportedAt: data.reportedAt,
        subscribed: data.subscribed,
      },
      data.meta,
    );
  }

  // The owner's: Hide and Show, Delete (its handle typed) and Restore.
  @UseGuards(AuthGuard, RecentProofGuard)
  @Delete(":hubId")
  async deleteHub(
    @Param("hubId", new ParseUUIDPipe()) hubId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: DeleteHubDto,
  ) {
    return apiOk(await this.lifecycle.delete(hubId, user.userId, dto.handle));
  }

  @UseGuards(AuthGuard)
  @Post(":hubId/restore")
  @HttpCode(200)
  async restore(@Param("hubId", new ParseUUIDPipe()) hubId: string, @CurrentUser() user: AuthUser) {
    return apiOk(await this.lifecycle.restore(hubId, user.userId));
  }

  @UseGuards(AuthGuard, RecentProofGuard)
  @Post(":hubId/hide")
  @HttpCode(200)
  async hide(@Param("hubId", new ParseUUIDPipe()) hubId: string, @CurrentUser() user: AuthUser) {
    return apiOk(await this.lifecycle.hide(hubId, user.userId));
  }

  @UseGuards(AuthGuard)
  @Post(":hubId/show")
  @HttpCode(200)
  async show(@Param("hubId", new ParseUUIDPipe()) hubId: string, @CurrentUser() user: AuthUser) {
    return apiOk(await this.lifecycle.show(hubId, user.userId));
  }

  // The owner's transfer to a manager of at least 7 days, and its Cancel.
  @UseGuards(AuthGuard, RecentProofGuard)
  @Post(":hubId/transfer")
  async transfer(
    @Param("hubId", new ParseUUIDPipe()) hubId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: TransferHubDto,
  ) {
    return apiOk(await this.transfers.start(hubId, user.userId, dto.toUserId));
  }

  @UseGuards(AuthGuard, RecentProofGuard)
  @Delete(":hubId/transfer")
  async cancelTransfer(
    @Param("hubId", new ParseUUIDPipe()) hubId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return apiOk(await this.transfers.cancel(hubId, user.userId));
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

  // Manage › Hub › People: everyone in the hub reads it; what each may change follows their role.
  @UseGuards(AuthGuard)
  @Get(":hubId/people")
  async listPeople(
    @Param("hubId", new ParseUUIDPipe()) hubId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return apiOk(await this.people.list(hubId, user.userId));
  }

  @UseGuards(AuthGuard, RecentProofGuard)
  @Post(":hubId/invitations")
  async invite(
    @Param("hubId", new ParseUUIDPipe()) hubId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: InviteToHubDto,
  ) {
    return apiOk(await this.people.invite(hubId, user.userId, dto.email, dto.role));
  }

  @UseGuards(AuthGuard, RecentProofGuard)
  @Post(":hubId/invitations/:invitationId/resend")
  @HttpCode(200)
  async resendInvitation(
    @Param("hubId", new ParseUUIDPipe()) hubId: string,
    @Param("invitationId", new ParseUUIDPipe()) invitationId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return apiOk(await this.people.resend(hubId, user.userId, invitationId));
  }

  @UseGuards(AuthGuard, RecentProofGuard)
  @Delete(":hubId/invitations/:invitationId")
  async revokeInvitation(
    @Param("hubId", new ParseUUIDPipe()) hubId: string,
    @Param("invitationId", new ParseUUIDPipe()) invitationId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return apiOk(await this.people.revoke(hubId, user.userId, invitationId));
  }

  @UseGuards(AuthGuard, RecentProofGuard)
  @Post(":hubId/leave")
  @HttpCode(200)
  async leave(@Param("hubId", new ParseUUIDPipe()) hubId: string, @CurrentUser() user: AuthUser) {
    return apiOk(await this.people.leave(hubId, user.userId));
  }

  @UseGuards(AuthGuard)
  @Patch(":hubId/people/:userId")
  async changeRole(
    @Param("hubId", new ParseUUIDPipe()) hubId: string,
    @Param("userId", new ParseUUIDPipe()) userId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: ChangeHubRoleDto,
  ) {
    return apiOk(await this.people.changeRole(hubId, user.userId, userId, dto.role));
  }

  @UseGuards(AuthGuard, RecentProofGuard)
  @Delete(":hubId/people/:userId")
  async removePerson(
    @Param("hubId", new ParseUUIDPipe()) hubId: string,
    @Param("userId", new ParseUUIDPipe()) userId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return apiOk(await this.people.remove(hubId, user.userId, userId));
  }

  // Manage › Overview (for those who run the hub) and Manage › Collections (for the hub's people).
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

  // Manage › Comments and Manage › Access, for those who run the hub.
  @UseGuards(AuthGuard)
  @Get(":hubId/manage/comments")
  async manageComments(
    @Param("hubId", new ParseUUIDPipe()) hubId: string,
    @CurrentUser() user: AuthUser,
    @Query() query: HubCommentsQueryDto,
  ) {
    const { data, nextCursor } = await this.manage.comments(hubId, user.userId, query);
    return apiOk(data, { limit: query.limit ?? 20, nextCursor });
  }

  @UseGuards(AuthGuard)
  @Get(":hubId/manage/access")
  async manageAccess(
    @Param("hubId", new ParseUUIDPipe()) hubId: string,
    @CurrentUser() user: AuthUser,
    @Query() query: HubAccessQueryDto,
  ) {
    return apiOk(await this.manage.access(hubId, user.userId, query));
  }

  // Access' Subscribers, for those who run the hub: the most recent, and Remove.
  @UseGuards(AuthGuard)
  @Get(":hubId/manage/subscribers")
  async subscribers(
    @Param("hubId", new ParseUUIDPipe()) hubId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return apiOk(await this.subscriptions.subscribers(hubId, user.userId));
  }

  @UseGuards(AuthGuard)
  @Delete(":hubId/subscribers/:userId")
  async removeSubscriber(
    @Param("hubId", new ParseUUIDPipe()) hubId: string,
    @Param("userId", new ParseUUIDPipe()) subscriberId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return apiOk(await this.subscriptions.remove(hubId, user.userId, subscriberId));
  }

  // Access' Blocked, for those who run the hub: Block (from a subscriber's row) and Unblock.
  @UseGuards(AuthGuard)
  @Get(":hubId/manage/blocked")
  async blocked(@Param("hubId", new ParseUUIDPipe()) hubId: string, @CurrentUser() user: AuthUser) {
    return apiOk(await this.blocks.blocked(hubId, user.userId));
  }

  @UseGuards(AuthGuard)
  @Put(":hubId/blocks/:userId")
  async block(
    @Param("hubId", new ParseUUIDPipe()) hubId: string,
    @Param("userId", new ParseUUIDPipe()) userId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return apiOk(await this.blocks.block(hubId, user.userId, userId));
  }

  @UseGuards(AuthGuard)
  @Delete(":hubId/blocks/:userId")
  async unblock(
    @Param("hubId", new ParseUUIDPipe()) hubId: string,
    @Param("userId", new ParseUUIDPipe()) userId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return apiOk(await this.blocks.unblock(hubId, user.userId, userId));
  }

  // The signed-in person's own subscription: Subscribe, Unsubscribe, and the bell (mute).
  @UseGuards(AuthGuard)
  @Put(":hubId/subscription")
  async subscribe(
    @Param("hubId", new ParseUUIDPipe()) hubId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return apiOk(await this.subscriptions.subscribe(hubId, user.userId));
  }

  @UseGuards(AuthGuard)
  @Delete(":hubId/subscription")
  async unsubscribe(
    @Param("hubId", new ParseUUIDPipe()) hubId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return apiOk(await this.subscriptions.unsubscribe(hubId, user.userId));
  }

  @UseGuards(AuthGuard)
  @Patch(":hubId/subscription")
  async mute(
    @Param("hubId", new ParseUUIDPipe()) hubId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: SetSubscriptionDto,
  ) {
    return apiOk(await this.subscriptions.setMuted(hubId, user.userId, dto.muted));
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
