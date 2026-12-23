import "dotenv/config";
import {
  emitEvent,
  initializeTelemetry,
  shutdownTelemetry,
} from "../common/observability/telemetry";
import { validateEnv } from "../config/env.validation";
import { PrismaService } from "../database/prisma.service";
import { ExportJobs } from "../modules/exports/export-jobs";
import { importJobService } from "../modules/imports/import-jobs";
import { expireImportDrafts } from "../modules/imports/import-maintenance";
import {
  LinkMetadataLookup,
  startLinkMetadataQueue,
} from "../modules/resources/link-metadata-lookup";
import { linkTitlesEnabled } from "../modules/resources/page-metadata";
import { emailConfig } from "./config";
import { EmailDelivery, startEmailQueue } from "./delivery";
import { CaptureProvider, ResendProvider } from "./provider";

async function main() {
  await initializeTelemetry();
  validateEnv(process.env);
  const config = emailConfig(process.env, true);
  const prisma = new PrismaService();
  const provider =
    config.provider === "resend"
      ? new ResendProvider(config.apiKey ?? "", config.from ?? "", config.replyTo ?? "")
      : new CaptureProvider();
  // A sustained Redis outage ends the worker (exit 1) rather than reconnecting
  // forever; the stack's capped restart policy decides what happens next.
  const onRedisOutage = () => void stop(true);
  const runtime = startEmailQueue(
    new EmailDelivery(prisma, provider, config.secret, config.dailyShare),
    config.redisUrl,
    config.prefix,
    { onRedisOutage },
  );
  // Link metadata lookups share the worker process and Redis (not under test
  // unless LINK_TITLES=on, never when LINK_TITLES=off).
  const metadata = linkTitlesEnabled()
    ? startLinkMetadataQueue(new LinkMetadataLookup(prisma), config.redisUrl, config.prefix, {
        onRedisOutage,
      })
    : null;
  const imports = importJobService(prisma);
  let importWork: Promise<unknown> | undefined;
  const importTimer = setInterval(() => {
    if (importWork) return;
    importWork = imports
      .runJobBatch()
      .catch(() => emitEvent("imports.job_failed", {}, "warn"))
      .finally(() => {
        importWork = undefined;
      });
  }, 1000);
  // Prepared exports: one at a time, each made outside any transaction.
  const exportJobs = new ExportJobs(prisma);
  let exportWork: Promise<unknown> | undefined;
  const exportTimer = setInterval(() => {
    if (exportWork) return;
    exportWork = exportJobs
      .runOne()
      .catch(() => emitEvent("exports.job_failed", {}, "warn"))
      .finally(() => {
        exportWork = undefined;
      });
  }, 1000);
  let expiryWork: Promise<unknown> | undefined;
  const expire = () => {
    if (expiryWork) return;
    expiryWork = expireImportDrafts(prisma)
      .catch(() => emitEvent("imports.cleanup_failed", {}, "warn"))
      .then(() => exportJobs.purge())
      .catch(() => emitEvent("exports.purge_failed", {}, "warn"))
      .then(() => imports.notifyReadyDrafts())
      .catch(() => emitEvent("imports.ready_notice_failed", {}, "warn"))
      .finally(() => {
        expiryWork = undefined;
      });
  };
  const expiryTimer = setInterval(expire, 60_000);
  expire();
  emitEvent("email.worker_started");
  let stopping = false;
  async function stop(failed = false) {
    if (stopping) return;
    stopping = true;
    clearInterval(expiryTimer);
    clearInterval(importTimer);
    clearInterval(exportTimer);
    const deadline = setTimeout(() => process.exit(1), 10_000);
    try {
      await Promise.all([runtime.close(), metadata?.close(), expiryWork, importWork, exportWork]);
      await prisma.$disconnect();
      emitEvent("email.worker_stopped");
      await shutdownTelemetry();
      clearTimeout(deadline);
      process.exit(failed ? 1 : 0);
    } catch {
      process.exit(1);
    }
  }
  process.once("SIGTERM", () => void stop());
  process.once("SIGINT", () => void stop());
  // No raw exception output from a credential-bearing worker.
  process.on("uncaughtException", () => void stop(true));
  process.on("unhandledRejection", () => void stop(true));
}
void main().catch(async () => {
  await shutdownTelemetry();
  process.exit(1);
});
