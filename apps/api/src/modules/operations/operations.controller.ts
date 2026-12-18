import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  UseGuards,
} from "@nestjs/common";
import { Authority } from "src/common/authority.interceptor";
import { AuthGuard } from "../../common/guards/auth.guard";
import { apiOk } from "../../common/utils/response.util";
import {
  AccountListQueryDto,
  HoldsQueryDto,
  HubsQueryDto,
  IdentityCheckDto,
  OperationDto,
} from "./operations.dto";
import { OperationsService, type OperatorRequest } from "./operations.service";

@UseGuards(AuthGuard)
// Operations open their own audited authority transaction (OperationsService).
@Authority("owns-transaction")
@Controller("api/v1/operations")
export class OperationsController {
  constructor(private readonly operations: OperationsService) {}
  @Get("accounts") async accounts(
    @Req() req: OperatorRequest,
    @Query() query: AccountListQueryDto,
  ) {
    const result = await this.operations.listAccounts(req, query);
    return apiOk({ accounts: result.items, invitations: result.invitations }, result.meta);
  }
  @Get("accounts/:id") async account(
    @Req() req: OperatorRequest,
    @Param("id", new ParseUUIDPipe()) id: string,
  ) {
    return apiOk(await this.operations.account(req, id));
  }
  @Post("accounts/:id/identity") async verifyIdentity(
    @Req() req: OperatorRequest,
    @Param("id", new ParseUUIDPipe()) id: string,
    @Body() dto: IdentityCheckDto,
  ) {
    return apiOk(await this.operations.verifyIdentity(req, id, dto));
  }
  @Get("reports") async reports(@Req() req: OperatorRequest) {
    return apiOk(await this.operations.listReports(req));
  }
  @Get("hubs") async hubs(@Req() req: OperatorRequest, @Query() query: HubsQueryDto) {
    const result = await this.operations.listHubs(req, query);
    return apiOk(result.items, result.meta);
  }
  @Get("hubs/:id") async hub(
    @Req() req: OperatorRequest,
    @Param("id", new ParseUUIDPipe()) id: string,
  ) {
    return apiOk(await this.operations.hub(req, id));
  }
  @Get("holds") async holds(@Req() req: OperatorRequest, @Query() query: HoldsQueryDto) {
    const result = await this.operations.holds(req, query);
    return apiOk(result.view, result.meta);
  }
  @Post("commands") async command(@Req() req: OperatorRequest, @Body() dto: OperationDto) {
    return apiOk(await this.operations.command(req, dto));
  }
}
