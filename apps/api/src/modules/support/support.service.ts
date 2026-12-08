import { Injectable } from "@nestjs/common";
import { renderSupportMessage } from "@ntumie/email";
import { appError } from "../../common/errors/app-exception";
import type { AuthUser } from "../../common/interfaces/auth-user.interface";
import { PrismaService } from "../../database/prisma.service";
import { emailConfig } from "../../email/config";
import { enqueueRenderedEmail } from "../../email/outbox";

// Help's Contact support: the message goes to the support inbox through the email outbox, its
// Reply-To the person who wrote, so a reply from the inbox answers them. Signed in, the account's
// own address is the one answered. Nothing else is kept.
@Injectable()
export class SupportService {
  constructor(private readonly prisma: PrismaService) {}

  async send(viewer: AuthUser | null, input: { email?: string; message: string }) {
    const config = emailConfig();
    const inbox = config.replyTo;
    if (!inbox) throw appError("service_unavailable");
    const account = viewer
      ? await this.prisma.user.findUnique({
          where: { id: viewer.userId },
          select: { email: true, username: true },
        })
      : null;
    const from = account?.email ?? input.email?.trim().toLowerCase();
    const message = input.message.trim();
    if (!from || !message) throw appError("bad_request");
    const rendered = await renderSupportMessage({
      from,
      username: account?.username,
      message,
      supportInbox: inbox,
      supportUrl: config.supportUrl,
    });
    await this.prisma.$transaction((tx) =>
      enqueueRenderedEmail(tx, {
        secret: config.secret,
        suppressionSecret: config.suppressionSecret,
        to: inbox,
        replyTo: from,
        unsuppressible: true,
        identifier: `support:${crypto.randomUUID()}`,
        rendered,
        expiresAt: new Date(Date.now() + 86_400_000),
      }),
    );
  }
}
