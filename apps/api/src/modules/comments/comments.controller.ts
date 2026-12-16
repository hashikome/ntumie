import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from "@nestjs/common";
import { ApiCookieAuth, ApiTags } from "@nestjs/swagger";
import type { Request } from "express";
import { CurrentUser } from "src/common/decorators/current-user.decorator";
import { AuthGuard } from "src/common/guards/auth.guard";
import { OptionalAuthGuard } from "src/common/guards/optional-auth.guard";
import type { AuthUser } from "src/common/interfaces/auth-user.interface";
import { linkKeyFrom } from "src/common/utils/link-key.util";
import { apiOk } from "src/common/utils/response.util";
import { CommentsService } from "./comments.service";
import { CommentQueryDto, CreateCommentDto, UpdateCommentDto } from "./dto/comment.dto";

@ApiTags("comments")
@Controller("api/v1/collections/:id/comments")
export class CollectionCommentsController {
  constructor(private readonly comments: CommentsService) {}

  @UseGuards(OptionalAuthGuard)
  @Get()
  async list(
    @Param("id", new ParseUUIDPipe()) id: string,
    @CurrentUser() user: AuthUser | null,
    @Query() query: CommentQueryDto,
    @Headers("x-link-key") headerKey?: string,
    @Req() req?: Request,
  ) {
    const result = await this.comments.list(id, user, linkKeyFrom(headerKey, req), query);
    return apiOk(result.data, { limit: query.limit ?? 20, nextCursor: result.nextCursor });
  }

  @ApiCookieAuth("session")
  @UseGuards(AuthGuard)
  @Post()
  async create(
    @Param("id", new ParseUUIDPipe()) id: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: CreateCommentDto,
    @Headers("x-link-key") headerKey?: string,
    @Req() req?: Request,
  ) {
    return apiOk(await this.comments.create(id, user, linkKeyFrom(headerKey, req), dto));
  }
}

// Literal action routes are declared before the bare :id routes.
@ApiTags("comments")
@ApiCookieAuth("session")
@UseGuards(AuthGuard)
@Controller("api/v1/comments")
export class CommentsController {
  constructor(private readonly comments: CommentsService) {}

  @Post(":id/hide") @HttpCode(200) hide(
    @Param("id", new ParseUUIDPipe()) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.comments.setHidden(id, user, true).then(apiOk);
  }

  @Post(":id/show") @HttpCode(200) show(
    @Param("id", new ParseUUIDPipe()) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.comments.setHidden(id, user, false).then(apiOk);
  }

  @Post(":id/accept") @HttpCode(200) accept(
    @Param("id", new ParseUUIDPipe()) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.comments.setAccepted(id, user, true).then(apiOk);
  }

  @Post(":id/unaccept") @HttpCode(200) unaccept(
    @Param("id", new ParseUUIDPipe()) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.comments.setAccepted(id, user, false).then(apiOk);
  }

  @Post(":id/pin") @HttpCode(200) pin(
    @Param("id", new ParseUUIDPipe()) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.comments.setPinned(id, user, true).then(apiOk);
  }

  @Post(":id/unpin") @HttpCode(200) unpin(
    @Param("id", new ParseUUIDPipe()) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.comments.setPinned(id, user, false).then(apiOk);
  }

  @Patch(":id") update(
    @Param("id", new ParseUUIDPipe()) id: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: UpdateCommentDto,
  ) {
    return this.comments.update(id, user, dto).then(apiOk);
  }

  @Delete(":id") remove(
    @Param("id", new ParseUUIDPipe()) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.comments.remove(id, user).then(apiOk);
  }
}
