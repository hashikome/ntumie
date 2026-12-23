import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  UploadedFile,
  UseGuards,
} from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import { ApiConsumes, ApiCookieAuth, ApiTags } from "@nestjs/swagger";
import { Authority } from "../../common/authority.interceptor";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { AuthGuard } from "../../common/guards/auth.guard";
import type { AuthUser } from "../../common/interfaces/auth-user.interface";
import { apiOk } from "../../common/utils/response.util";
import {
  CreateImportDto,
  ImportHubQuery,
  ImportRevisionDto,
  ImportRowsDto,
  ImportRowsQuery,
} from "./dto/import-draft.dto";
import { IMPORT_BYTES } from "./import-parser";
import { ImportsService } from "./imports.service";

@ApiTags("imports")
@ApiCookieAuth("session")
@UseGuards(AuthGuard)
@Controller("api/v1/imports")
export class ImportsController {
  constructor(private readonly service: ImportsService) {}

  @Post()
  @ApiConsumes("multipart/form-data")
  @Authority(
    "after-parse",
    FileInterceptor("file", {
      limits: { fileSize: IMPORT_BYTES, files: 1, fields: 1, parts: 3, fieldSize: 64 },
    }),
  )
  async create(
    @CurrentUser() user: AuthUser,
    @Body() dto: CreateImportDto,
    @UploadedFile() file?: { buffer: Buffer; size: number; originalname?: string },
  ) {
    return apiOk(await this.service.create(user, dto.hubId, file));
  }

  // Literal routes before :id.
  @Get("current") async current(@CurrentUser() user: AuthUser, @Query() query: ImportHubQuery) {
    return apiOk(await this.service.current(user, query.hubId));
  }

  @Get(":id") async read(@CurrentUser() user: AuthUser, @Param("id", ParseUUIDPipe) id: string) {
    return apiOk(await this.service.read(user, id));
  }

  @Get(":id/rows") async rows(
    @CurrentUser() user: AuthUser,
    @Param("id", ParseUUIDPipe) id: string,
    @Query() query: ImportRowsQuery,
  ) {
    return apiOk(await this.service.rows(user, id, query));
  }

  @Post(":id/rows") async changeRows(
    @CurrentUser() user: AuthUser,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: ImportRowsDto,
  ) {
    return apiOk(await this.service.changeRows(user, id, dto));
  }

  @Post(":id/review") async review(
    @CurrentUser() user: AuthUser,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: ImportRevisionDto,
  ) {
    return apiOk(await this.service.review(user, id, dto.version));
  }

  @Post(":id/commit") async commit(
    @CurrentUser() user: AuthUser,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: ImportRevisionDto,
  ) {
    return apiOk(await this.service.commit(user, id, dto.version));
  }

  @Post(":id/undo") async undo(
    @CurrentUser() user: AuthUser,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: ImportRevisionDto,
  ) {
    return apiOk(await this.service.undo(user, id, dto.version));
  }

  @Delete(":id") async discard(
    @CurrentUser() user: AuthUser,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: ImportRevisionDto,
  ) {
    return apiOk(await this.service.discard(user, id, dto.version));
  }
}
