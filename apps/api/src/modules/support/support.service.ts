import { Injectable } from "@nestjs/common";
import { renderSupportMessage } from "@ntumie/email";
import { appError } from "../../common/errors/app-exception";
import type { AuthUser } from "../../common/interfaces/auth-user.interface";
import { PrismaService } from "../../database/prisma.service";
import { emailConfig } from "../../email/config";
import { SUPPORT_DAILY_RESERVE, spendToday } from "../../email/daily-share";
import { enqueueRenderedEmail } from "../../email/outbox";

// Help's Contact support and the footer's Send feedback: the message goes to the support inbox through
// the email outbox, its Reply-To the person who wrote (when they gave an address), so a reply from the
// inbox answers them. Signed in, the account's own address is the one answered. Nothing else is kept.
@Injectable()
export class SupportService {
  constructor(private readonly prisma: PrismaService) {}

  async send(
    viewer: AuthUser | null,
    input: { kind?: "support" | "feedback"; email?: string; message: string },
  ) {
    const kind = input.kind ?? "support";
    const config = emailConfig();
    const inbox = config.replyTo;
    if (!inbox) throw appError("service_unavailable");
    const account = viewer
      ? await this.prisma.user.findUnique({
          where: { id: viewer.userId },
          select: { email: true, username: true },
        })
      : null;
    const from = account?.email ?? (input.email?.trim().toLowerCase() || undefined);
    const message = input.message.trim();
    // Support needs somewhere to answer; feedback may come with no address at all.
    if ((kind === "support" && !from) || !message) throw appError("bad_request");
    const rendered = await renderSupportMessage({
      kind,
      from,
      username: account?.username,
      message,
      supportInbox: inbox,
      supportUrl: config.supportUrl,
    });
    await this.prisma.$transaction(async (tx) => {
      // Support never waits behind invitations, and past its daily reserve it is refused.
      if ((await spendToday(tx, "support")) > SUPPORT_DAILY_RESERVE)
        throw appError("support_limit");
      await enqueueRenderedEmail(tx, {
        secret: config.secret,
        suppressionSecret: config.suppressionSecret,
        to: inbox,
        ...(from ? { replyTo: from } : {}),
        unsuppressible: true,
        counted: false,
        identifier: `support:${crypto.randomUUID()}`,
        rendered,
        expiresAt: new Date(Date.now() + 86_400_000),
      });
    });
  }
}
