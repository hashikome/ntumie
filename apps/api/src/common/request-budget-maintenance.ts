import { Inject, Injectable, OnModuleDestroy, OnModuleInit, Optional } from "@nestjs/common";
import { PrismaService } from "../database/prisma.service";
import { Prisma } from "../generated/prisma/client";
import { readingDays } from "../modules/analytics/reading-counts";
import { purgeDeletedHubs } from "../modules/hubs/hub-lifecycle.service";
import { notificationDays } from "../modules/notifications/notifications.service";
import { deleteDueAccounts, retryRemovals } from "../operations/account-deletion";
import type { SignInClient } from "../signin/client";
import { SIGN_IN_CLIENT } from "../signin/sign-in.service";
import { emitEvent } from "./observability/telemetry";

@Injectable()
export class RequestBudgetMaintenance implements OnModuleInit, OnModuleDestroy {
  private timer?: ReturnType<typeof setInterval>;
  private pending?: Promise<void>;
  constructor(
    private readonly prisma: PrismaService,
    @Optional() @Inject(SIGN_IN_CLIENT) private readonly signIn: SignInClient | null = null,
  ) {}
  onModuleInit() {
    this.timer = setInterval(() => {
      this.pending ??= this.prune()
        .catch(() => emitEvent("budget.maintenance_failed", {}, "warn"))
        .finally(() => {
          this.pending = undefined;
        });
    }, 60_000);
    this.timer.unref();
  }
  async prune(): Promise<void> {
    await purgeDeletedHubs(this.prisma);
    await deleteDueAccounts(this.prisma);
    await retryRemovals(this.prisma, this.signIn);
    await this.prisma.$executeRaw`
      DELETE FROM pending_action_payloads WHERE token_hash IN (
        SELECT token_hash FROM pending_action_payloads WHERE expires_at < clock_timestamp()
        ORDER BY expires_at LIMIT 1000 FOR UPDATE SKIP LOCKED
      )`;
    // An invitation, the team's or a hub's, stays listed 30 days from when it expired or was
    // revoked (goneShown in common/invitations.ts), then goes with the address it was sent to.
    await this.prisma.$executeRaw`
      DELETE FROM service_invitations WHERE id IN (
        SELECT id FROM service_invitations
        WHERE expires_at < clock_timestamp() - interval '30 days'
           OR revoked_at < clock_timestamp() - interval '30 days'
        ORDER BY expires_at LIMIT 1000 FOR UPDATE SKIP LOCKED
      )`;
    await this.prisma.$executeRaw`
      DELETE FROM hub_invitations WHERE id IN (
        SELECT id FROM hub_invitations
        WHERE expires_at < clock_timestamp() - interval '30 days'
           OR revoked_at < clock_timestamp() - interval '30 days'
        ORDER BY expires_at LIMIT 1000 FOR UPDATE SKIP LOCKED
      )`;
    await this.prisma.$executeRaw`
      DELETE FROM audit_logs WHERE id IN (
        SELECT id FROM audit_logs WHERE category = 'operation' AND created_at < clock_timestamp() - interval '730 days'
        ORDER BY created_at LIMIT 1000 FOR UPDATE SKIP LOCKED
      )`;
    // Notifications are kept 90 days (notificationDays).
    await this.prisma.$executeRaw`
      DELETE FROM notifications WHERE id IN (
        SELECT id FROM notifications
        WHERE created_at < clock_timestamp() - make_interval(days => ${notificationDays})
        ORDER BY created_at LIMIT 1000 FOR UPDATE SKIP LOCKED
      )`;
    // Reading counts are kept 180 days (readingDays); a beacon's event id two days.
    const oldest = Prisma.sql`(now() AT TIME ZONE 'UTC')::date - ${readingDays}::int`;
    await this.prisma.$executeRaw`
      DELETE FROM collection_daily_views WHERE (collection_id, day, source) IN (
        SELECT collection_id, day, source FROM collection_daily_views WHERE day < ${oldest}
        LIMIT 1000 FOR UPDATE SKIP LOCKED
      )`;
    await this.prisma.$executeRaw`
      DELETE FROM resource_daily_clicks WHERE (resource_id, day) IN (
        SELECT resource_id, day FROM resource_daily_clicks WHERE day < ${oldest}
        LIMIT 1000 FOR UPDATE SKIP LOCKED
      )`;
    await this.prisma.$executeRaw`
      DELETE FROM hub_daily_subscribers WHERE (hub_id, day) IN (
        SELECT hub_id, day FROM hub_daily_subscribers WHERE day < ${oldest}
        LIMIT 1000 FOR UPDATE SKIP LOCKED
      )`;
    await this.prisma.$executeRaw`
      DELETE FROM reading_events WHERE event_id IN (
        SELECT event_id FROM reading_events WHERE created_at < clock_timestamp() - interval '2 days'
        ORDER BY created_at LIMIT 1000 FOR UPDATE SKIP LOCKED
      )`;
    await this.prisma.$executeRaw`
      DELETE FROM request_budgets WHERE key IN (
        SELECT key FROM request_budgets WHERE expires_at < clock_timestamp() - interval '1 day'
        ORDER BY expires_at LIMIT 1000 FOR UPDATE SKIP LOCKED
      )`;
  }
  async onModuleDestroy() {
    clearInterval(this.timer);
    await this.pending;
  }
}
