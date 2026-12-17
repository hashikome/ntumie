import { Body, Controller, Header, HttpCode, Post, UseGuards } from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import { CurrentUser } from "src/common/decorators/current-user.decorator";
import { AuthGuard } from "src/common/guards/auth.guard";
import type { AuthUser } from "src/common/interfaces/auth-user.interface";
import { apiOk } from "src/common/utils/response.util";
import { ReportDto } from "./dto/report.dto";
import { ReportsService } from "./reports.service";

@ApiTags("reports")
@Controller("api/v1/reports")
export class ReportsController {
  constructor(private readonly reports: ReportsService) {}

  @Post()
  @HttpCode(201)
  @UseGuards(AuthGuard)
  @Header("Cache-Control", "private, no-store")
  @ApiOperation({ summary: "Report a collection, a hub or a comment to the Ntumie team" })
  async create(@Body() body: ReportDto, @CurrentUser() user: AuthUser) {
    return apiOk(await this.reports.create(user, body));
  }
}
