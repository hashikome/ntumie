import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Req,
  UseGuards,
} from "@nestjs/common";
import { Authority } from "src/common/authority.interceptor";
import { AuthGuard } from "../../common/guards/auth.guard";
import { apiOk } from "../../common/utils/response.util";
import { InviteCommandDto, InviteDto, TeamRemoveDto, TeamRoleDto } from "./administration.dto";
import { AdministrationService } from "./administration.service";
import type { OperatorRequest } from "./operations.service";

@UseGuards(AuthGuard)
// Operations open their own audited authority transaction (OperationsService).
@Authority("owns-transaction")
@Controller("api/v1/operations/team")
export class AdministrationController {
  constructor(private readonly administration: AdministrationService) {}
  @Get() async team(@Req() req: OperatorRequest) {
    return apiOk(await this.administration.team(req));
  }
  // Literal routes first: `invitations` never reaches the `:id` routes below.
  @Post("invitations") async invite(@Req() req: OperatorRequest, @Body() dto: InviteDto) {
    return apiOk(await this.administration.invite(req, dto));
  }
  @Post("invitations/:id") async changeInvitation(
    @Req() req: OperatorRequest,
    @Param("id", new ParseUUIDPipe()) id: string,
    @Body() dto: InviteCommandDto,
  ) {
    return apiOk(await this.administration.changeInvitation(req, id, dto));
  }
  @Patch(":id") async changeRole(
    @Req() req: OperatorRequest,
    @Param("id", new ParseUUIDPipe()) id: string,
    @Body() dto: TeamRoleDto,
  ) {
    return apiOk(await this.administration.changeRole(req, id, dto));
  }
  @Post(":id/remove") async remove(
    @Req() req: OperatorRequest,
    @Param("id", new ParseUUIDPipe()) id: string,
    @Body() dto: TeamRemoveDto,
  ) {
    return apiOk(await this.administration.remove(req, id, dto));
  }
}
