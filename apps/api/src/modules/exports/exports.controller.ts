import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Res,
  StreamableFile,
  UseGuards,
} from "@nestjs/common";
import { ApiCookieAuth, ApiTags } from "@nestjs/swagger";
import type { Response } from "express";
import { Authority } from "src/common/authority.interceptor";
import { CurrentUser } from "src/common/decorators/current-user.decorator";
import { AuthGuard } from "src/common/guards/auth.guard";
import type { AuthUser } from "src/common/interfaces/auth-user.interface";
import { apiOk } from "src/common/utils/response.util";
import { DataExportDto } from "./dto/data-export.dto";
import { DocumentExportDto } from "./dto/document-export.dto";
import { HubExportDto } from "./dto/hub-export.dto";
import { ExportsService } from "./exports.service";
import type { ExportFile } from "./render";

function send(res: Response, file: ExportFile) {
  res.set({
    "Content-Type": file.contentType,
    "Content-Disposition": `attachment; filename="${file.filename}"`,
    "Cache-Control": "private, no-store",
  });
  return new StreamableFile(file.body);
}

@ApiTags("exports")
@ApiCookieAuth("session")
@UseGuards(AuthGuard)
@Controller("api/v1/exports")
export class ExportsController {
  constructor(private readonly exportsService: ExportsService) {}

  // One collection as a document: the answer is the file. It only reads, so it renders outside
  // the authority lock.
  @Authority("read-only")
  @Post()
  async document(
    @Body() dto: DocumentExportDto,
    @CurrentUser() user: AuthUser,
    @Res({ passthrough: true }) res: Response,
  ) {
    return send(res, await this.exportsService.document(user, dto));
  }

  // A hub's collections: the file (200), or a prepared export (202) when it is too big to make in
  // the request. The service makes the file outside the lock and takes it only to write.
  @Authority("owns-transaction")
  @Post("hub")
  @HttpCode(200)
  async hub(
    @Body() dto: HubExportDto,
    @CurrentUser() user: AuthUser,
    @Res({ passthrough: true }) res: Response,
  ) {
    const made = await this.exportsService.hub(user, dto);
    if ("file" in made) return send(res, made.file);
    res.status(202);
    return apiOk(made.job);
  }

  // Manage › Export: the hub's collections to choose from and the person's recent exports of it.
  @Get("hub")
  async hubPage(@CurrentUser() user: AuthUser, @Query("hubId", ParseUUIDPipe) hubId: string) {
    return apiOk(await this.exportsService.hubPage(user, hubId));
  }

  // Settings › Account › Download your data: the copy kept for the person, and a new one.
  @Get("data")
  async data(@CurrentUser() user: AuthUser) {
    return apiOk(await this.exportsService.data(user));
  }

  @Authority("owns-transaction")
  @Post("data")
  @HttpCode(202)
  async prepareData(@Body() dto: DataExportDto, @CurrentUser() user: AuthUser) {
    return apiOk(await this.exportsService.prepareData(user, dto));
  }

  @Get(":id")
  async job(@CurrentUser() user: AuthUser, @Param("id", ParseUUIDPipe) id: string) {
    return apiOk(await this.exportsService.job(user, id));
  }

  @Get(":id/file")
  async file(
    @CurrentUser() user: AuthUser,
    @Param("id", ParseUUIDPipe) id: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    return send(res, await this.exportsService.file(user, id));
  }
}
