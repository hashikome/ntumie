import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Req,
  Res,
  UseGuards,
} from "@nestjs/common";
import { ApiCookieAuth, ApiTags } from "@nestjs/swagger";
import type { Request, Response } from "express";
import { CurrentUser } from "src/common/decorators/current-user.decorator";
import { AuthGuard } from "src/common/guards/auth.guard";
import { OptionalAuthGuard } from "src/common/guards/optional-auth.guard";
import { RecentProofGuard } from "src/common/guards/recent-proof.guard";
import type { AuthUser } from "src/common/interfaces/auth-user.interface";
import { conditionalGetHit } from "src/common/utils/etag.util";
import { linkKeyFrom } from "src/common/utils/link-key.util";
import { apiOk } from "src/common/utils/response.util";
import { CollectionsService } from "./collections.service";
import { CollectionImpactDto } from "./dto/collection-impact.dto";
import { CreateCollectionDto } from "./dto/create-collection.dto";
import { AcceptInvitationDto, CreateShareDto, UpdateShareDto } from "./dto/create-share.dto";
import { UpdateCollectionDto } from "./dto/update-collection.dto";

@ApiTags("collections")
@Controller("api/v1/collections")
export class CollectionsController {
  constructor(private readonly collectionsService: CollectionsService) {}

  // Literal route, declared before every :id route: the invited address's session accepts.
  @ApiCookieAuth("session")
  @UseGuards(AuthGuard)
  @Post("invitations/accept")
  async acceptInvitation(@CurrentUser() user: AuthUser, @Body() dto: AcceptInvitationDto) {
    return apiOk(await this.collectionsService.acceptInvitation(user, dto.token));
  }

  @UseGuards(AuthGuard)
  @Post()
  async create(@CurrentUser() user: AuthUser, @Body() dto: CreateCollectionDto) {
    return apiOk(await this.collectionsService.create(user, dto));
  }

  @ApiCookieAuth("session")
  @UseGuards(AuthGuard)
  @Patch(":id")
  async update(
    @Param("id", new ParseUUIDPipe()) id: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: UpdateCollectionDto,
  ) {
    return apiOk(await this.collectionsService.update(id, user, dto));
  }

  @ApiCookieAuth("session")
  @UseGuards(AuthGuard)
  @Delete(":id")
  async remove(
    @Param("id", new ParseUUIDPipe()) id: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: CollectionImpactDto,
  ) {
    return apiOk(await this.collectionsService.remove(id, user, dto));
  }

  // Reset link: a new key for a link-only collection; the old link stops working.
  @ApiCookieAuth("session")
  @UseGuards(AuthGuard)
  @Post(":id/link/reset")
  async resetLink(@Param("id", new ParseUUIDPipe()) id: string, @CurrentUser() user: AuthUser) {
    return apiOk(await this.collectionsService.resetLink(id, user));
  }

  @ApiCookieAuth("session")
  @UseGuards(AuthGuard)
  @Get(":id/impact")
  async impact(@Param("id", new ParseUUIDPipe()) id: string, @CurrentUser() user: AuthUser) {
    return apiOk(await this.collectionsService.impact(id, user));
  }

  @UseGuards(AuthGuard)
  @Get(":id/shares")
  async listShares(@Param("id", new ParseUUIDPipe()) id: string, @CurrentUser() user: AuthUser) {
    return apiOk(await this.collectionsService.listShares(id, user));
  }

  @ApiCookieAuth("session")
  @UseGuards(AuthGuard)
  @Post(":id/shares")
  async createShare(
    @Param("id", new ParseUUIDPipe()) id: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: CreateShareDto,
  ) {
    return apiOk(await this.collectionsService.createShare(id, user, dto));
  }

  @ApiCookieAuth("session")
  @UseGuards(AuthGuard, RecentProofGuard)
  @Delete(":id/shares/:userId")
  async removeShare(
    @Param("id", new ParseUUIDPipe()) id: string,
    @Param("userId", new ParseUUIDPipe()) userId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return apiOk(await this.collectionsService.removeShare(id, user, userId));
  }

  @ApiCookieAuth("session")
  @UseGuards(AuthGuard)
  @Patch(":id/shares/:userId")
  async updateShare(
    @Param("id", new ParseUUIDPipe()) id: string,
    @Param("userId", new ParseUUIDPipe()) userId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: UpdateShareDto,
  ) {
    return apiOk(await this.collectionsService.updateShare(id, user, userId, dto.role));
  }

  @ApiCookieAuth("session")
  @UseGuards(AuthGuard)
  @Patch(":id/invitations/:invitationId")
  async updateInvitation(
    @Param("id", new ParseUUIDPipe()) id: string,
    @Param("invitationId", new ParseUUIDPipe()) invitationId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: UpdateShareDto,
  ) {
    return apiOk(await this.collectionsService.updateInvitation(id, user, invitationId, dto.role));
  }

  @ApiCookieAuth("session")
  @UseGuards(AuthGuard, RecentProofGuard)
  @Delete(":id/invitations/:invitationId")
  async removeInvitation(
    @Param("id", new ParseUUIDPipe()) id: string,
    @Param("invitationId", new ParseUUIDPipe()) invitationId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return apiOk(await this.collectionsService.removeInvitation(id, user, invitationId));
  }

  @ApiCookieAuth("session")
  @UseGuards(AuthGuard)
  @Post(":id/save")
  async save(
    @Param("id", new ParseUUIDPipe()) id: string,
    @CurrentUser() user: AuthUser,
    @Req() req: Request,
    @Headers("x-link-key") headerKey?: string,
  ) {
    return apiOk(await this.collectionsService.save(id, user, linkKeyFrom(headerKey, req)));
  }

  @ApiCookieAuth("session")
  @UseGuards(AuthGuard)
  @Delete(":id/save")
  async unsave(@Param("id", new ParseUUIDPipe()) id: string, @CurrentUser() user: AuthUser) {
    return apiOk(await this.collectionsService.unsave(id, user));
  }

  // The reader's map: hub, sibling collections with their sections, and next.
  @UseGuards(OptionalAuthGuard)
  @Get(":id/outline")
  async outline(
    @Param("id", new ParseUUIDPipe()) id: string,
    @CurrentUser() user: AuthUser | null,
    @Headers("x-link-key") headerKey?: string,
    @Req() req?: Request,
  ) {
    return apiOk(await this.collectionsService.outline(id, user, linkKeyFrom(headerKey, req)));
  }

  // The immutable collection ID resolves current ownership and authorization.
  @UseGuards(OptionalAuthGuard)
  @Get(":id")
  async getById(
    @Param("id", new ParseUUIDPipe()) id: string,
    @CurrentUser() user: AuthUser | null,
    @Headers("x-link-key") headerKey?: string,
    @Req() req?: Request,
    @Res({ passthrough: true }) res?: Response,
  ) {
    const data = await this.collectionsService.getById(id, user, linkKeyFrom(headerKey, req));
    if (conditionalGetHit(req, res, data.etag, data.lastModified)) {
      return;
    }
    return apiOk(data.collection, { etag: data.etag });
  }
}
