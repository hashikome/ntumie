import { Injectable, UnauthorizedException } from "@nestjs/common";
import type { ExportJob, HubExportJob, HubExportPage } from "@ntumie/types";
import { gunzipSync } from "fflate";
import { recordAudit } from "src/common/audit";
import { recheckSession } from "src/common/authority.interceptor";
import { spendDailyBudget } from "src/common/daily-budget";
import { appError } from "src/common/errors/app-exception";
import { AuthUser } from "src/common/interfaces/auth-user.interface";
import { calendarDay, ianaZone } from "src/common/utils/time-zone";
import { PrismaService } from "src/database/prisma.service";
import { Collection, Prisma } from "src/generated/prisma/client";
import { CollectionPolicyService } from "../hubs/collection-policy.service";
import { hubRole, runsHub } from "../hubs/current-hub";
import { DataExportDto } from "./dto/data-export.dto";
import { DocumentExportDto } from "./dto/document-export.dto";
import { HubExportDto } from "./dto/hub-export.dto";
import { CONTENT_TYPES, EXTENSIONS } from "./export-document";
import { exportCollections, loadExport, measureExport } from "./export-loader";
import { type ExportFile, inMemory, renderDocument, writeHubExport } from "./render";

/** Up to this many links (referenced collections' included) an export downloads at once. */
const AT_ONCE_LINKS = 1000;
/** And up to this many rows in all (links, sections, references); more is prepared. */
const AT_ONCE_ROWS = 3000;
/** A prepared file works this many days, then the purge deletes it. */
const KEEP_DAYS = 7;
/** Prepared exports a person may ask for in a day; one waits at a time. */
const DAILY_PREPARED = 10;
/** Copies of their data a person may ask for in a day; one is kept at a time. */
const DAILY_DATA = 2;

const jobFields = {
  id: true,
  kind: true,
  label: true,
  format: true,
  state: true,
  fileName: true,
  size: true,
  createdAt: true,
  expiresAt: true,
} satisfies Prisma.ExportJobSelect;
type JobRow = Prisma.ExportJobGetPayload<{ select: typeof jobFields }>;

const toWire = (job: JobRow): ExportJob => ({
  id: job.id,
  kind: job.kind as ExportJob["kind"],
  label: job.label,
  format: job.format as ExportJob["format"],
  state: job.state as ExportJob["state"],
  fileName: job.fileName,
  size: job.size,
  createdAt: job.createdAt.toISOString(),
  expiresAt: job.expiresAt.toISOString(),
});

const typeOfName = (name: string) =>
  (Object.entries(EXTENSIONS).find(([, ext]) => name.endsWith(`.${ext}`))?.[0] ??
    "zip") as keyof typeof CONTENT_TYPES;

// Export: a collection's own document (PDF, Word or Markdown) for its keepers, made in the request;
// and Manage's export of a hub's collections for its owner and managers, made in the request up to
// 1,000 links, prepared by the worker beyond (export-jobs.ts) and kept 7 days for the person who
// asked.
@Injectable()
export class ExportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly policy: CollectionPolicyService,
  ) {}

  /** One collection as a document. Read-only: it runs outside the authority lock. */
  async document(user: AuthUser, dto: DocumentExportDto): Promise<ExportFile> {
    const collection = await this.prisma.collection.findUnique({ where: { id: dto.collectionId } });
    const access =
      collection && (await this.policy.resolveMany([collection], user)).get(collection.id);
    // An unreadable collection answers as a missing one; a collection's curation is its keepers' to take.
    if (!collection || !access?.canRead) throw appError("not_found");
    if (!access.keeps) throw appError("forbidden");
    // A document is made whole in the request, so a collection too big for that is refused.
    if ((await measureExport(this.prisma, [collection])).tooBig)
      throw appError("payload_too_large");
    const [exported] = await loadExport(this.prisma, this.policy, user, [collection]);
    const zone = await this.zoneOf(user, dto.timeZone);
    return renderDocument(dto.format, exported, calendarDay(new Date(), zone));
  }

  /**
   * A hub's collections, at once or prepared. Everything is read and made outside the authority
   * lock; only the audit entry and the job are written under it, with the session and the role
   * checked again there.
   */
  async hub(user: AuthUser, dto: HubExportDto): Promise<{ file: ExportFile } | { job: ExportJob }> {
    const { collections, label } = await this.chosen(user, dto.hubId, dto.collectionIds);
    const refs = dto.refs ?? false;
    const zone = await this.zoneOf(user, dto.timeZone);
    const now = new Date();
    const ids = collections.map((c) => c.id);
    const exported = await exportCollections(this.prisma, this.policy, user, collections, refs);
    const size = await measureExport(this.prisma, exported);
    if (size.tooBig) throw appError("payload_too_large");
    let file: ExportFile | null = null;
    if (size.links <= AT_ONCE_LINKS && size.rows <= AT_ONCE_ROWS) {
      const sink = inMemory();
      const made = await writeHubExport(
        dto.format,
        size.batches,
        (batch) => loadExport(this.prisma, this.policy, user, batch),
        zone,
        now,
        sink.push,
      );
      file = { ...made, body: sink.body() };
    }
    const job = await this.prisma.withAuthority(async () => {
      if (!(await recheckSession(this.prisma, user))) throw new UnauthorizedException();
      return this.prisma.$transaction(async (tx) => {
        if (!runsHub(await hubRole(tx, user.userId, dto.hubId))) throw appError("forbidden");
        await recordAudit(tx, {
          hubId: dto.hubId,
          actorUserId: user.userId,
          action: "collections.export",
          // One collection is named, as its own export would be; more are counted.
          ...(collections.length === 1 ? { collectionId: collections[0].id } : {}),
          facts: {
            format: dto.format,
            scope: dto.collectionIds ? "chosen" : "all",
            delivery: file ? "download" : "prepared",
            collections: collections.length,
            referenced: exported.length - collections.length,
            links: size.links,
          },
        });
        if (file) return null;
        const [waiting, today] = await Promise.all([
          tx.exportJob.count({
            where: { userId: user.userId, kind: "export", state: "preparing" },
          }),
          tx.exportJob.count({
            where: {
              userId: user.userId,
              kind: "export",
              createdAt: { gt: new Date(now.getTime() - 86_400_000) },
            },
          }),
        ]);
        if (waiting || today >= DAILY_PREPARED) throw appError("too_many_requests");
        return tx.exportJob.create({
          data: {
            userId: user.userId,
            hubId: dto.hubId,
            kind: "export",
            label,
            format: dto.format,
            collectionIds: ids,
            refs,
            timeZone: zone,
            createdAt: now,
            expiresAt: new Date(now.getTime() + KEEP_DAYS * 86_400_000),
          },
          select: jobFields,
        });
      });
    });
    return file ? { file } : { job: toWire(job as JobRow) };
  }

  /**
   * Manage › Export: the hub's collections to choose from (each with its links and the collections
   * of the hub it references that the person can open, to count "Include N referenced
   * collections"), and the person's prepared exports of it for their 7 days.
   */
  async hubPage(user: AuthUser, hubId: string): Promise<HubExportPage> {
    if (!runsHub(await hubRole(this.prisma, user.userId, hubId))) throw appError("forbidden");
    const rows = await this.prisma.collection.findMany({
      where: { hubId },
      orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
    });
    const access = await this.policy.resolveMany(rows, user);
    const collections = rows.filter((c) => access.get(c.id)?.canRead);
    const ids = collections.map((c) => c.id);
    const [links, refs, jobs] = await Promise.all([
      this.prisma.$queryRaw<{ id: string; links: number }[]>`
        SELECT collection_id AS id, count(*)::int AS links FROM resources
        WHERE collection_id = ANY(${ids}::uuid[]) AND kind = 'external_link'
        GROUP BY collection_id`,
      this.prisma.$queryRaw<
        { id: string; kind: string; collectionId: string; linkedCollectionId: string | null }[]
      >`
        SELECT id, kind, collection_id AS "collectionId", linked_collection_id AS "linkedCollectionId"
        FROM resources WHERE collection_id = ANY(${ids}::uuid[]) AND kind = 'collection_link'`,
      this.prisma.exportJob.findMany({
        where: { userId: user.userId, hubId, kind: "export", expiresAt: { gt: new Date() } },
        orderBy: { createdAt: "desc" },
        take: 20,
        select: jobFields,
      }),
    ]);
    const linkCount = new Map(links.map((row) => [row.id, row.links]));
    const targets = await this.policy.readableReferences(refs, user);
    const referenced = new Map<string, Set<string>>();
    for (const ref of refs) {
      const target = targets.get(ref.id);
      if (!target || target.id === ref.collectionId) continue;
      const set = referenced.get(ref.collectionId) ?? new Set<string>();
      referenced.set(ref.collectionId, set.add(target.id));
    }
    return {
      collections: collections.map((c) => ({
        id: c.id,
        title: c.title,
        links: linkCount.get(c.id) ?? 0,
        references: [...(referenced.get(c.id) ?? [])],
      })),
      // A hub's export is stored with the format asked for; only the data export is a zip.
      recent: jobs.map((job) => toWire(job) as HubExportJob),
    };
  }

  /** Settings › Account › Download your data: the person's copy while it works, or none. */
  async data(user: AuthUser): Promise<ExportJob | null> {
    const job = await this.prisma.exportJob.findFirst({
      where: { userId: user.userId, kind: "data", expiresAt: { gt: new Date() } },
      orderBy: { createdAt: "desc" },
      select: jobFields,
    });
    return job && toWire(job);
  }

  /**
   * Asks for a new copy of the person's data, prepared by the worker and emailed. One is kept at a
   * time, so asking again replaces the last; while one is being prepared, asking again is that one.
   */
  async prepareData(user: AuthUser, dto: DataExportDto): Promise<ExportJob> {
    const zone = await this.zoneOf(user, dto.timeZone);
    return this.prisma.withAuthority(async () => {
      if (!(await recheckSession(this.prisma, user))) throw new UnauthorizedException();
      return this.prisma.$transaction(async (tx) => {
        const waiting = await tx.exportJob.findFirst({
          where: { userId: user.userId, kind: "data", state: "preparing" },
          select: jobFields,
        });
        if (waiting) return toWire(waiting);
        await spendDailyBudget(tx, "data-export", user.userId, 1, DAILY_DATA, "too_many_requests");
        await tx.exportJob.deleteMany({ where: { userId: user.userId, kind: "data" } });
        const now = new Date();
        const job = await tx.exportJob.create({
          data: {
            userId: user.userId,
            kind: "data",
            label: "Your data",
            format: "zip",
            timeZone: zone,
            createdAt: now,
            expiresAt: new Date(now.getTime() + KEEP_DAYS * 86_400_000),
          },
          select: jobFields,
        });
        return toWire(job);
      });
    });
  }

  async job(user: AuthUser, id: string): Promise<ExportJob> {
    return toWire(await this.owned(user, id, jobFields));
  }

  /** The prepared file, for the person who asked while it works. */
  async file(user: AuthUser, id: string): Promise<ExportFile> {
    const job = await this.owned(user, id, { state: true, fileName: true, file: true });
    if (job.state !== "ready" || !job.file || !job.fileName) throw appError("not_found");
    return {
      filename: job.fileName,
      contentType: CONTENT_TYPES[typeOfName(job.fileName)],
      body: Buffer.from(gunzipSync(job.file)),
    };
  }

  // Only its owner, only while it works, and a hub export only while they still run its hub: any
  // other job, someone else's or an expired one, answers the same not found. The file is read only
  // once the job is known to be theirs.
  private async owned<S extends Prisma.ExportJobSelect>(user: AuthUser, id: string, select: S) {
    const where = { id, userId: user.userId, expiresAt: { gt: new Date() } };
    const job = await this.prisma.exportJob.findFirst({
      where,
      select: { kind: true, hubId: true },
    });
    const allowed =
      job &&
      (job.kind !== "export" ||
        (job.hubId !== null && runsHub(await hubRole(this.prisma, user.userId, job.hubId))));
    const found = allowed && (await this.prisma.exportJob.findFirst({ where, select }));
    if (!found) throw appError("not_found");
    return found;
  }

  // Every collection of the hub, or the ones chosen (all in it, in the order given). The hub's
  // owner and managers keep every collection in it; anyone else is refused.
  private async chosen(user: AuthUser, hubId: string, ids?: string[]) {
    if (!runsHub(await hubRole(this.prisma, user.userId, hubId))) throw appError("forbidden");
    const wanted = ids && [...new Set(ids)];
    const rows = await this.prisma.collection.findMany({
      where: { hubId, ...(wanted ? { id: { in: wanted } } : {}) },
      orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
    });
    const access = await this.policy.resolveMany(rows, user);
    const readable = rows.filter((c) => access.get(c.id)?.canRead);
    if (wanted && readable.length !== wanted.length) throw appError("not_found");
    // A hub with no collections has nothing to export.
    if (!readable.length) throw appError("bad_request");
    const collections: Collection[] = wanted
      ? wanted.map((id) => readable.find((c) => c.id === id) as Collection)
      : readable;
    const label = !wanted
      ? `All collections (${collections.length})`
      : collections.length === 1
        ? collections[0].title
        : `${collections.length} collections`;
    return { collections, label: label.slice(0, 300) };
  }

  // The day in a file's name: the person's setting, else the browser's zone the form sent, else UTC.
  private async zoneOf(user: AuthUser, requested?: string) {
    const person = await this.prisma.user.findUnique({
      where: { id: user.userId },
      select: { timeZone: true },
    });
    return person?.timeZone ?? (requested && ianaZone(requested)) ?? "UTC";
  }
}
