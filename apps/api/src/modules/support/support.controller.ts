import { Body, Controller, Header, HttpCode, Post, UseGuards } from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import { CurrentUser } from "src/common/decorators/current-user.decorator";
import { OptionalAuthGuard } from "src/common/guards/optional-auth.guard";
import type { AuthUser } from "src/common/interfaces/auth-user.interface";
import { apiOk } from "src/common/utils/response.util";
import { SupportMessageDto } from "./dto/support-message.dto";
import { SupportService } from "./support.service";

@ApiTags("support")
@Controller("api/v1/support")
export class SupportController {
  constructor(private readonly support: SupportService) {}

  @Post()
  @HttpCode(202)
  @UseGuards(OptionalAuthGuard)
  @Header("Cache-Control", "private, no-store")
  @ApiOperation({ summary: "Send a message to support" })
  async send(@Body() body: SupportMessageDto, @CurrentUser() viewer: AuthUser | null) {
    await this.support.send(viewer, body);
    return apiOk({ sent: true });
  }
}
