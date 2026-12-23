import { publicOrigins } from "@ntumie/config/public-origins";
import { renderFileReady } from "@ntumie/email";
import type { HubExportFormat } from "@ntumie/types";
import { Gzip } from "fflate";
import { emitEvent } from "src/common/observability/telemetry";
import type { PrismaService } from "src/database/prisma.service";
import { emailConfig } from "src/email/config";
import { enqueueRenderedEmail } from "src/email/outbox";
import { CollectionPolicyService } from "../hubs/collection-policy.service";
import { hubRole, runsHub } from "../hubs/current-hub";
import { exportCollections, loadExport, measureExport } from "./export-loader";
import { FORMAT_NAMES, writeHubExport } from "./render";

/** A prepared file holds at most this much. */
const MAX_FILE_BYTES = 50 * 1024 * 1024;
/**
 * And is stored in at most this much, compressed: writing it to PostgreSQL takes several times its
 * size in memory, and under the worker's 256 MB a 15 MB value was stored and a 25 MB one killed the
 * process. Text compresses well (a CSV of 80,000 links stores in about 3 MB); a workbook or a zip,
 * already compressed, reaches this first, at nearly 300,000 links.
 */
const MAX_STORED_BYTES = 12 * 1024 * 1024;
const MAX_ATTEMPTS = 3;
class TooBig extends Error {}
const LEASE = "10 minutes";

interface Claimed {
  id: string;
  userId: string;
  hubId: string | null;
  format: string;
  label: string;
  collectionIds: string[];
  refs: boolean;
  timeZone: string;
  attempts: number;
  createdAt: Date;
  expiresAt: Date;
}

// The worker's prepared exports, in three short steps: claim one waiting job under a lease (a
// worker that stops mid-way leaves it to be taken again once the lease ends, up to 3 attempts);
// make the file with no transaction open, as its owner would see it now; then, in one transaction,
// store it and queue its email. `runOne` and `purge` take the time, so tests need no timers.
export class ExportJobs {
  private readonly policy: CollectionPolicyService;
  constructor(private readonly prisma: PrismaService) {
    this.policy = new CollectionPolicyService(prisma);
  }

  /** Prepare the oldest waiting export; false when none waits. */
  async runOne(now = new Date()): Promise<boolean> {
    // A job whose attempts are spent, and whose last one has stopped, is given up.
    await this.prisma.exportJob.updateMany({
      where: {
        state: "preparing",
        attempts: { gte: MAX_ATTEMPTS },
        OR: [{ leasedUntil: null }, { leasedUntil: { lt: now } }],
      },
      data: { state: "failed", leasedUntil: null },
    });
    const [job] = await this.prisma.$queryRaw<Claimed[]>`
      UPDATE export_jobs SET attempts = attempts + 1,
        leased_until = ${now}::timestamptz + ${LEASE}::interval
      WHERE id = (SELECT id FROM export_jobs
        WHERE kind = 'export' AND state = 'preparing' AND attempts < ${MAX_ATTEMPTS}
          AND (leased_until IS NULL OR leased_until < ${now}::timestamptz)
        ORDER BY created_at LIMIT 1 FOR UPDATE SKIP LOCKED)
      RETURNING id, user_id AS "userId", hub_id AS "hubId", format, label,
        collection_ids AS "collectionIds", refs, time_zone AS "timeZone", attempts,
        created_at AS "createdAt", expires_at AS "expiresAt"`;
    if (!job) return false;
    try {
      await this.prepare(job, now);
    } catch {
      // Taken again on a later tick, until its attempts run out; then it has failed.
      await this.prisma.exportJob.updateMany({
        where: { id: job.id, state: "preparing", attempts: job.attempts },
        data:
          job.attempts >= MAX_ATTEMPTS
            ? { state: "failed", leasedUntil: null }
            : { leasedUntil: null },
      });
      emitEvent("exports.job_failed", {}, "warn");
    }
    return true;
  }

  /** Delete every prepared file past its 7 days; the email's link then says it expired. */
  purge(now = new Date()) {
    return this.prisma.exportJob.deleteMany({ where: { expiresAt: { lte: now } } });
  }

  private async prepare(job: Claimed, now: Date) {
    const user = await this.prisma.user.findFirst({
      where: { id: job.userId, accountState: "active" },
      select: { id: true, email: true },
    });
    // Made as its owner would see it now: someone who no longer runs the hub gets nothing.
    if (!user || !job.hubId || !runsHub(await hubRole(this.prisma, user.id, job.hubId)))
      return this.fail(job);
    const viewer = { userId: user.id };
    const rows = await this.prisma.collection.findMany({
      where: { hubId: job.hubId, id: { in: job.collectionIds } },
    });
    const access = await this.policy.resolveMany(rows, viewer);
    const order = new Map(job.collectionIds.map((id, i) => [id, i]));
    const chosen = rows
      .filter((c) => access.get(c.id)?.canRead)
      .sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
    if (!chosen.length) return this.fail(job);
    const collections = await exportCollections(this.prisma, this.policy, viewer, chosen, job.refs);
    const measured = await measureExport(this.prisma, collections);
    // A collection that grew past what can be made at once fails it before anything is loaded.
    if (measured.tooBig) return this.fail(job);
    const format = job.format as HubExportFormat;
    // Written straight into its compressed copy, a batch of collections at a time; past either
    // limit it stops and fails.
    const compressed: Uint8Array[] = [];
    let stored = 0;
    const gzip = new Gzip({ level: 6 }, (chunk) => {
      stored += chunk.length;
      if (stored > MAX_STORED_BYTES) throw new TooBig();
      compressed.push(chunk);
    });
    let size = 0;
    const file = await writeHubExport(
      format,
      measured.batches,
      (batch) => loadExport(this.prisma, this.policy, viewer, batch),
      job.timeZone,
      job.createdAt,
      (chunk) => {
        size += chunk.length;
        if (size > MAX_FILE_BYTES) throw new TooBig();
        gzip.push(chunk);
      },
    ).catch((error: unknown) => {
      if (error instanceof TooBig) return null;
      throw error;
    });
    if (!file) return this.fail(job);
    try {
      gzip.push(new Uint8Array(0), true);
    } catch (error) {
      if (error instanceof TooBig) return this.fail(job);
      throw error;
    }
    const body = Buffer.concat(compressed);
    const config = emailConfig();
    const rendered = await renderFileReady({
      kind: "export",
      what: `${job.label}, as ${FORMAT_NAMES[format]}`,
      downloadUrl: new URL(`/exports/${job.id}`, publicOrigins(process.env).webOrigin).href,
      until: new Intl.DateTimeFormat("en-GB", {
        day: "numeric",
        month: "long",
        year: "numeric",
        timeZone: job.timeZone,
      }).format(job.expiresAt),
      recipient: user.email,
      supportUrl: config.supportUrl,
    });
    await this.prisma.$transaction(async (tx) => {
      // Only this claim may finish it: a job taken again after its lease ended is the later one's.
      const done = await tx.exportJob.updateMany({
        where: { id: job.id, state: "preparing", attempts: job.attempts },
        data: {
          state: "ready",
          file: body,
          size,
          fileName: file.filename,
          readyAt: now,
          leasedUntil: null,
        },
      });
      if (!done.count) return;
      await enqueueRenderedEmail(tx, {
        secret: config.secret,
        suppressionSecret: config.suppressionSecret,
        to: user.email,
        identifier: `export-ready:${job.id}`,
        rendered,
        expiresAt: job.expiresAt,
      });
    });
  }

  private async fail(job: Claimed) {
    await this.prisma.exportJob.updateMany({
      where: { id: job.id, state: "preparing", attempts: job.attempts },
      data: { state: "failed", leasedUntil: null },
    });
  }
}
