import { Injectable } from "@nestjs/common";
import {
  type NotificationKind,
  type NotificationSettings,
  type NotificationSettingsUpdate,
  type NotificationSwitch,
  type NotificationView,
  notificationGroupOf,
  notificationKinds,
  notificationSwitches,
  type ReportKind,
} from "@ntumie/types";
import type { AuthUser } from "../../common/interfaces/auth-user.interface";
import { PrismaService } from "../../database/prisma.service";
import type { Notification } from "../../generated/prisma/client";
import { hubInSight } from "../hubs/availability";
import { CollectionPolicyService } from "../hubs/collection-policy.service";
import { hubsOf, runsHub } from "../hubs/current-hub";

/** Notices are kept this long (the maintenance tick purges older ones). */
export const notificationDays = 90;
/** A page of the list. */
const PAGE = 50;
/** The badge counts at most this many unread notices (it shows "99+" past it). */
const BADGE_LIMIT = 100;

/** Notices about something the recipient reads: dropped once they no longer can. */
const aboutReading = new Set<NotificationKind>([
  "question",
  "comment",
  "reply",
  "share",
  "publish",
]);
const replyTargets = ["your_question", "your_comment", "a_discussion"] as const;
/** Whose thread a reply is in; an unknown value reads as a discussion they're in. */
const repliedTo = (to: string | null) =>
  replyTargets.find((target) => target === to) ?? "a_discussion";

/** Notices to a hub's own people about what happened to it. */
const aboutTheirHub = new Set<NotificationKind>([
  "collection_held",
  "collection_released",
  "hub_held",
  "hub_released",
  "hub_handed",
  "hub_closed",
  "hub_reopened",
  "hub_hidden",
  "hub_deleting",
]);

/** The kinds a person's off groups hide; the always-on kinds are never among them. */
const kindsOff = (off: string[]) =>
  notificationKinds.filter((kind) => off.includes(notificationGroupOf[kind]));

const keptSince = () => new Date(Date.now() - notificationDays * 86_400_000);
type Detail = Record<string, unknown>;
const text = (detail: Detail, key: string) =>
  typeof detail[key] === "string" ? (detail[key] as string) : null;

/**
 * Reading notifications. Each row holds ids; names, titles and the team's reason are read now, so a
 * renamed hub or collection reads as it is. A notice about something the recipient reads (a
 * question, a reply, a share, a publish) drops when they can no longer read it; a notice of an
 * outcome (a hold, a closed report, a hub being deleted) never does, since what went out of sight
 * is its point.
 */
@Injectable()
export class NotificationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly policy: CollectionPolicyService,
  ) {}

  async list(user: AuthUser, cursor?: { createdAt: Date; id: string }) {
    const person = await this.prisma.user.findUniqueOrThrow({
      where: { id: user.userId },
      select: { notificationsSeenAt: true, notificationsOff: true },
    });
    const rows = await this.prisma.notification.findMany({
      where: {
        recipientUserId: user.userId,
        kind: { notIn: kindsOff(person.notificationsOff) },
        createdAt: { gte: keptSince() },
        ...(cursor && {
          OR: [
            { createdAt: { lt: cursor.createdAt } },
            { createdAt: cursor.createdAt, id: { lt: cursor.id } },
          ],
        }),
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: PAGE,
    });
    const items = await this.resolve(rows, user, person.notificationsSeenAt);
    const last = rows.length === PAGE ? rows[rows.length - 1] : null;
    return { items, next: last ? { createdAt: last.createdAt, id: last.id } : null };
  }

  /** The badge: unread notices the list would show, counted the same way. */
  async unread(user: AuthUser): Promise<number> {
    const person = await this.prisma.user.findUniqueOrThrow({
      where: { id: user.userId },
      select: { notificationsSeenAt: true, notificationsOff: true },
    });
    const rows = await this.prisma.notification.findMany({
      where: {
        recipientUserId: user.userId,
        kind: { notIn: kindsOff(person.notificationsOff) },
        createdAt: {
          gte: keptSince(),
          ...(person.notificationsSeenAt && { gt: person.notificationsSeenAt }),
        },
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: BADGE_LIMIT,
    });
    return (await this.readable(rows, user)).shown.length;
  }

  /** Settings › Notifications: the groups turned off, and each subscribed hub's switch. */
  async settings(user: AuthUser): Promise<NotificationSettings> {
    const [person, hubs, subscriptions] = await Promise.all([
      this.prisma.user.findUniqueOrThrow({
        where: { id: user.userId },
        select: { notificationsOff: true },
      }),
      hubsOf(this.prisma, user.userId),
      this.prisma.hubSubscription.findMany({
        where: { userId: user.userId, hub: hubInSight(user.userId) },
        orderBy: [{ hub: { name: "asc" } }, { hubId: "asc" }],
        select: { muted: true, hub: { select: { id: true, name: true, pictureSeed: true } } },
      }),
    ]);
    return {
      off: person.notificationsOff.filter((group): group is NotificationSwitch =>
        (notificationSwitches as readonly string[]).includes(group),
      ),
      runsHub: hubs.some((hub) => runsHub(hub.role)),
      hubs: subscriptions.map(({ hub, muted }) => ({ ...hub, muted })),
    };
  }

  /** Saved as each switch changes; a hub's switch is its subscription's mute. */
  async updateSettings(user: AuthUser, update: NotificationSettingsUpdate) {
    await this.prisma.$transaction(async (tx) => {
      if (update.off)
        await tx.user.update({
          where: { id: user.userId },
          data: { notificationsOff: [...new Set(update.off)] },
        });
      for (const { hubId, muted } of update.hubs ?? [])
        await tx.hubSubscription.updateMany({
          where: { hubId, userId: user.userId },
          data: { muted },
        });
    });
    return this.settings(user);
  }

  /** Opening Notifications resets the badge; what was new stays marked on that page. */
  async seen(user: AuthUser) {
    const now = new Date();
    await this.prisma.user.update({
      where: { id: user.userId },
      data: { notificationsSeenAt: now },
    });
    return { seenAt: now.toISOString() };
  }

  /**
   * The rows to show, and the collections the recipient reads now. A notice about something they
   * read drops once they can't; any other is kept.
   */
  private async readable(rows: Notification[], user: AuthUser) {
    const ids = [...new Set(rows.flatMap((row) => row.collectionId ?? []))];
    const collections = ids.length
      ? await this.prisma.collection.findMany({
          where: { id: { in: ids } },
          include: { hold: { select: { title: true } } },
        })
      : [];
    const access = await this.policy.resolveMany(collections, user);
    // Named as the recipient reads it now; one they can't read, as the public saw it when it was
    // held; otherwise unnamed.
    const titles = new Map(
      collections.flatMap((c) => {
        const title = access.get(c.id)?.canRead ? c.title : c.hold?.title;
        return title ? [[c.id, title] as const] : [];
      }),
    );
    const shown = rows.filter(
      (row) =>
        !aboutReading.has(row.kind as NotificationKind) ||
        (row.collectionId !== null && access.get(row.collectionId)?.canRead === true),
    );
    return { shown, titles };
  }

  private async resolve(
    all: Notification[],
    user: AuthUser,
    seenAt: Date | null,
  ): Promise<NotificationView[]> {
    const { shown: rows, titles } = await this.readable(all, user);
    const ids = (key: keyof Notification) => [
      ...new Set(rows.flatMap((row) => (row[key] as string | null) ?? [])),
    ];
    const [actors, hubs, inSight, audits, reports] = await Promise.all([
      this.prisma.user.findMany({
        where: { id: { in: ids("actorUserId") } },
        select: { id: true, username: true },
      }),
      this.prisma.hub.findMany({
        where: { id: { in: ids("hubId") } },
        select: { id: true, name: true, pictureSeed: true },
      }),
      this.prisma.hub.findMany({
        where: { id: { in: ids("hubId") }, ...hubInSight(user.userId) },
        select: { id: true },
      }),
      this.prisma.auditLog.findMany({
        where: { id: { in: ids("auditLogId") } },
        select: { id: true, reason: true, targetUserId: true },
      }),
      this.prisma.report.findMany({
        where: { id: { in: ids("reportId") } },
        select: { id: true, collectionId: true, hub: { select: { id: true, name: true } } },
      }),
    ]);
    const byId = <T extends { id: string }>(list: T[]) => new Map(list.map((row) => [row.id, row]));
    // A hand-over names the hub's new owner, as they're called now.
    const newOwners = byId(
      await this.prisma.user.findMany({
        where: { id: { in: audits.flatMap((row) => row.targetUserId ?? []) } },
        select: { id: true, name: true },
      }),
    );
    const [actor, hub, audit, report] = [byId(actors), byId(hubs), byId(audits), byId(reports)];
    const seen = new Set(inSight.map((row) => row.id));
    return rows.map((row) => {
      const detail = row.detail as Detail;
      const title = row.collectionId ? titles.get(row.collectionId) : undefined;
      const a = row.actorUserId ? actor.get(row.actorUserId) : undefined;
      // A hub is named while the reader can see it; a notice to its people about what happened to
      // it keeps the name they knew, though the hub is now out of sight.
      const h =
        row.hubId && (aboutTheirHub.has(row.kind as NotificationKind) || seen.has(row.hubId))
          ? hub.get(row.hubId)
          : undefined;
      const ev = row.auditLogId ? audit.get(row.auditLogId) : undefined;
      const r = row.reportId ? report.get(row.reportId) : undefined;
      const reportKind = text(detail, "reportKind") as ReportKind | null;
      const status = text(detail, "status");
      return {
        id: row.id,
        kind: row.kind as NotificationKind,
        createdAt: row.createdAt.toISOString(),
        unread: !seenAt || row.createdAt > seenAt,
        actor: a ? { userId: a.id, username: a.username } : null,
        hub: h ? { id: h.id, name: h.name, pictureSeed: h.pictureSeed } : null,
        collection: row.collectionId && title ? { id: row.collectionId, title } : null,
        threadId: row.commentId,
        repliedTo: row.kind === "reply" ? repliedTo(text(detail, "to")) : null,
        role:
          text(detail, "role") === "contributor"
            ? "contributor"
            : row.kind === "share"
              ? "viewer"
              : null,
        reason: ev?.reason ?? null,
        // A hold or a release opens its entry in the Audit log, which its recipients (the hub's
        // owner and managers) may read.
        auditEventId:
          (row.kind === "collection_held" || row.kind === "collection_released") && ev
            ? ev.id
            : null,
        until: text(detail, "until"),
        handedTo:
          row.kind === "hub_handed" && ev?.targetUserId
            ? (newOwners.get(ev.targetUserId)?.name ?? null)
            : null,
        report:
          row.kind === "report_closed" &&
          reportKind &&
          (status === "held" || status === "hidden" || status === "dismissed")
            ? {
                status,
                kind: reportKind,
                title: r?.collectionId
                  ? (title ?? null)
                  : r && seen.has(r.hub.id)
                    ? r.hub.name
                    : null,
                targetId: r?.collectionId ?? r?.hub.id ?? null,
              }
            : null,
        imported:
          row.kind === "import_ready"
            ? {
                importId: text(detail, "importId") ?? "",
                ready: Number(detail.ready ?? 0),
                attention: Number(detail.attention ?? 0),
              }
            : null,
        restored:
          row.kind === "account_restored"
            ? text(detail, "restored") === "reactivated"
              ? "reactivated"
              : "suspension_lifted"
            : null,
      };
    });
  }
}
