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
  Query,
  UseGuards,
} from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import type { HubTokenCheck } from "@ntumie/types";
import { CurrentUser } from "src/common/decorators/current-user.decorator";
import { AuthGuard } from "src/common/guards/auth.guard";
import { OptionalAuthGuard } from "src/common/guards/optional-auth.guard";
import type { AuthUser } from "src/common/interfaces/auth-user.interface";
import { apiOk } from "src/common/utils/response.util";
import { CursorQueryDto } from "../../common/dto/cursor-query.dto";
import { appError } from "../../common/errors/app-exception";
import { HubLifecycleService } from "../hubs/hub-lifecycle.service";
import { HubPeopleService } from "../hubs/hub-people.service";
import { HubTransferService } from "../hubs/hub-transfer.service";
import { HubsService } from "../hubs/hubs.service";
import { CollectionsService } from "./collections.service";
import { AcceptInvitationDto } from "./dto/create-share.dto";
import { HandleAvailabilityDto } from "./dto/handle-availability.dto";
import { HubCollectionsQueryDto } from "./dto/hub-collections-query.dto";
import { HubAccessQueryDto, HubCommentsQueryDto } from "./dto/hub-manage-query.dto";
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
  ) {}

  // Start a hub: the hub and its first collection together.
  @UseGuards(AuthGuard)
  @Post()
  async start(@CurrentUser() user: AuthUser, @Body() dto: StartHubDto) {
    return apiOk(await this.startHub.start(user, dto));
  }

  // Literal routes, declared before every :hubId route. The invited address's own session accepts an
  // invitation into a hub; anyone holding a token may ask whether it is one (the accept page's path).
  @UseGuards(AuthGuard)
  @Post("invitations/accept")
  async acceptInvitation(@CurrentUser() user: AuthUser, @Body() dto: AcceptInvitationDto) {
    return apiOk(await this.people.accept(user.userId, dto.token));
  }

  // A token from an emailed link into a hub: an invitation's or a transfer's (one accept page).
  @Post("invitations/check")
  @HttpCode(200)
  async checkInvitation(@Body() dto: AcceptInvitationDto) {
    if (await this.people.isInvitationToken(dto.token))
      return apiOk({ kind: "hub" } satisfies HubTokenCheck);
    if (await this.transfers.isTransferToken(dto.token))
      return apiOk({ kind: "transfer" } satisfies HubTokenCheck);
    throw appError("not_found");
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
    return apiOk({ hub: data.hub, collections: data.collections, state: data.state }, data.meta);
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
    return apiOk({ hub: data.hub, collections: data.collections, state: data.state }, data.meta);
  }

  // The owner's: Hide and Show, Delete (its handle typed) and Restore.
  @UseGuards(AuthGuard)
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

  @UseGuards(AuthGuard)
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
  @UseGuards(AuthGuard)
  @Post(":hubId/transfer")
  async transfer(
    @Param("hubId", new ParseUUIDPipe()) hubId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: TransferHubDto,
  ) {
    return apiOk(await this.transfers.start(hubId, user.userId, dto.toUserId));
  }

  @UseGuards(AuthGuard)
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

  @UseGuards(AuthGuard)
  @Post(":hubId/invitations")
  async invite(
    @Param("hubId", new ParseUUIDPipe()) hubId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: InviteToHubDto,
  ) {
    return apiOk(await this.people.invite(hubId, user.userId, dto.email, dto.role));
  }

  @UseGuards(AuthGuard)
  @Post(":hubId/invitations/:invitationId/resend")
  @HttpCode(200)
  async resendInvitation(
    @Param("hubId", new ParseUUIDPipe()) hubId: string,
    @Param("invitationId", new ParseUUIDPipe()) invitationId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return apiOk(await this.people.resend(hubId, user.userId, invitationId));
  }

  @UseGuards(AuthGuard)
  @Delete(":hubId/invitations/:invitationId")
  async revokeInvitation(
    @Param("hubId", new ParseUUIDPipe()) hubId: string,
    @Param("invitationId", new ParseUUIDPipe()) invitationId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return apiOk(await this.people.revoke(hubId, user.userId, invitationId));
  }

  @UseGuards(AuthGuard)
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

  @UseGuards(AuthGuard)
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
