import { Body, Controller, Header, HttpCode, Post, UseGuards } from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import { renderSupportMessage } from "@ntumie/email";
import { CurrentUser } from "src/common/decorators/current-user.decorator";
import { appError } from "src/common/errors/app-exception";
import { OptionalAuthGuard } from "src/common/guards/optional-auth.guard";
import type { AuthUser } from "src/common/interfaces/auth-user.interface";
import { apiOk } from "src/common/utils/response.util";
import { PrismaService } from "src/database/prisma.service";
import { emailConfig } from "src/email/config";
import { enqueueRenderedEmail } from "src/email/outbox";
import { SupportMessageDto } from "./dto/support-message.dto";

// Help's Contact support: the message goes to the support inbox through the email outbox, its
// Reply-To the person who wrote, so a reply from the inbox answers them. Nothing else is kept.
@ApiTags("support")
@Controller("api/v1/support")
export class SupportController {
  constructor(private readonly prisma: PrismaService) {}

  @Post()
  @HttpCode(202)
  @UseGuards(OptionalAuthGuard)
  @Header("Cache-Control", "private, no-store")
  @ApiOperation({ summary: "Send a message to support" })
  async send(@Body() body: SupportMessageDto, @CurrentUser() viewer: AuthUser | null) {
    const config = emailConfig();
    if (!config.replyTo) throw appError("service_unavailable");
    const account = viewer
      ? await this.prisma.user.findUnique({
          where: { id: viewer.userId },
          select: { email: true, username: true },
        })
      : null;
    const from = account?.email ?? body.email?.trim().toLowerCase();
    if (!from) throw appError("bad_request");
    const message = body.message.trim();
    if (!message) throw appError("bad_request");
    const rendered = await renderSupportMessage({
      from,
      username: account?.username,
      message,
      supportInbox: config.replyTo,
      supportUrl: config.supportUrl,
    });
    await this.prisma.$transaction((tx) =>
      enqueueRenderedEmail(tx, {
        secret: config.secret,
        suppressionSecret: config.suppressionSecret,
        to: config.replyTo as string,
        replyTo: from,
        identifier: `support:${crypto.randomUUID()}`,
        rendered,
        expiresAt: new Date(Date.now() + 86_400_000),
      }),
    );
    return apiOk({ sent: true });
  }
}
