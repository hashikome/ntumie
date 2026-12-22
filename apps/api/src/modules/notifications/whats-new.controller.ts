import { Controller, Get, UseGuards } from "@nestjs/common";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { AuthGuard } from "../../common/guards/auth.guard";
import type { AuthUser } from "../../common/interfaces/auth-user.interface";
import { apiOk } from "../../common/utils/response.util";
import { WhatsNewService } from "./whats-new.service";

// Your home's What's new.
@UseGuards(AuthGuard)
@Controller("api/v1/me/whats-new")
export class WhatsNewController {
  constructor(private readonly whatsNew: WhatsNewService) {}

  @Get()
  async read(@CurrentUser() user: AuthUser) {
    return apiOk(await this.whatsNew.read(user));
  }
}
