import { Injectable } from "@nestjs/common";
import type {
  ImportCandidate,
  ImportRowsPage,
  ImportSourceKind,
  ImportView,
  ImportWaiting,
} from "@ntumie/types";
import { recordAudit } from "../../common/audit";
import { appError } from "../../common/errors/app-exception";
import { AuthUser } from "../../common/interfaces/auth-user.interface";
import { errorClass } from "../../common/observability/privacy";
import { emitEvent } from "../../common/observability/telemetry";
import { PrismaService } from "../../database/prisma.service";
import type { ImportRow, Prisma } from "../../generated/prisma/client";
import { CollectionsService } from "../collections/collections.service";
import { hubRole, runsHub } from "../hubs/current-hub";
import { notify } from "../notifications/notify";
import { requestLinkMetadata } from "../resources/link-metadata";
import { ResourcesService } from "../resources/resources.service";
import { ImportRowsDto, ImportRowsQuery } from "./dto/import-draft.dto";
import {
  collectionAbout,
  IMPORT_BYTES,
  IMPORT_ROWS,
  type ImportDescriptions,
  importAddress,
  matchCollection,
  parseImport,
  sectionAbout,
} from "./import-parser";
import {
  candidatesFor,
  countsOf,
  importView,
  type LoadedDraft,
  newCollectionRead,
  rowStates,
  targetKey,
} from "./import-state";

const expiry = () => new Date(Date.now() + 30 * 86400_000);
/** Links the worker adds, or takes back out, in one batch. */
export const IMPORT_BATCH = 100;
/** Attempts a commit or undo gets before it gives up. */
export const IMPORT_JOB_ATTEMPTS = 3;
/** Unfinished imports a person may have in a hub at once (Q6). */
const IMPORTS_WAITING = 3;
const IMPORT_LOOKUPS_PER_DAY = IMPORT_ROWS * 3;

type Descriptions = Partial<ImportDescriptions>;
type EmptySection = { folder: string; section: string };

/** Where a link goes once its collection is chosen: the section the file names, if it has one. */
function placeIn(row: Pick<ImportRow, "section">, collection: ImportCandidate | undefined) {
  if (!row.section) return { sectionId: null, newSection: null };
  const name = row.section.toLocaleLowerCase();
  const found = collection?.sections.find((s) => s.title.toLocaleLowerCase() === name);
  return found
    ? { sectionId: found.id, newSection: null }
    : { sectionId: null, newSection: row.section };
}

@Injectable()
export class ImportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly collections: CollectionsService,
    private readonly resources: ResourcesService,
  ) {}

  /**
   * Reads the file, matches its folders to the hub's collections (Q1) and its sections to theirs,
   * and asks for every page's title and description, as saving a link does.
   */
  async create(
    user: AuthUser,
    hubId: string,
    file?: { buffer: Buffer; size: number; originalname?: string },
  ): Promise<ImportView> {
    await this.requireRuns(user, hubId);
    if (!file?.size || !Buffer.isBuffer(file.buffer)) throw appError("import_no_links");
    if (file.size > IMPORT_BYTES) throw appError("payload_too_large");
    if ((await this.waiting(user, hubId)).length >= IMPORTS_WAITING)
      throw appError("imports_waiting");
    const parsed = parseImport(file.buffer.toString("utf8"));
    const candidates = await candidatesFor(this.prisma, hubId, user.userId);
    const rows = parsed.links.map((link, position) => {
      const collection = matchCollection(link.folder, candidates);
      return {
        position,
        sourceLocation: link.sourceLocation,
        address: link.address,
        ...importAddress(link.address),
        folder: link.folder,
        section: link.section,
        folded: link.folded,
        fileTitle: link.fileTitle,
        note: link.note,
        tags: link.tags,
        collectionId: collection?.id ?? null,
        newCollection: collection ? null : link.folder,
        ...placeIn(link, collection),
      };
    });
    const fileName = (file.originalname ?? "").replace(/[\r\n\0]/g, "").slice(0, 255) || "import";
    const urls = [...new Set(rows.flatMap((r) => (r.url ? [r.url] : [])))];
    // The day's lookups are counted first, so a refused file leaves nothing behind.
    await this.charge(user, urls.length);
    const draft = await this.prisma.$transaction(async (tx) => {
      // Starting the next import ends Undo for the ones before it (Q8).
      await tx.importDraft.updateMany({
        where: { userId: user.userId, hubId, undoable: true },
        data: { undoable: false },
      });
      const created = await tx.importDraft.create({
        data: {
          userId: user.userId,
          hubId,
          sourceKind: parsed.sourceKind,
          fileName,
          descriptions: parsed.descriptions,
          emptySections: parsed.emptySections,
          expiresAt: expiry(),
        },
      });
      await tx.importRow.createMany({ data: rows.map((r) => ({ ...r, draftId: created.id })) });
      return created;
    });
    await requestLinkMetadata(this.prisma, urls);
    return this.read(user, draft.id);
  }

  /** The newest import not yet finished, for Start's notice and Overview. */
  async current(user: AuthUser, hubId: string): Promise<ImportWaiting | null> {
    await this.requireRuns(user, hubId);
    const [id] = await this.waiting(user, hubId);
    if (!id) return null;
    const draft = await this.load(user, id);
    const counts = countsOf(
      await rowStates(
        this.prisma,
        draft,
        await candidatesFor(this.prisma, draft.hubId, user.userId),
      ),
    );
    return {
      id: draft.id,
      sourceKind: draft.sourceKind as ImportWaiting["sourceKind"],
      fileName: draft.fileName,
      stage: draft.stage as ImportWaiting["stage"],
      ready: counts.ready,
      attention: counts.attention,
    };
  }

  async read(user: AuthUser, id: string) {
    return importView(this.prisma, await this.load(user, id), user.userId);
  }

  /** One status's links, a page at a time, in the file's order. */
  async rows(user: AuthUser, id: string, query: ImportRowsQuery): Promise<ImportRowsPage> {
    const draft = await this.load(user, id);
    const all = await rowStates(
      this.prisma,
      draft,
      await candidatesFor(this.prisma, draft.hubId, user.userId),
    );
    const after = query.cursor === undefined ? -1 : Number(query.cursor);
    if (!Number.isInteger(after)) throw appError("invalid_cursor");
    const limit = query.limit ?? 25;
    const matching = all.filter((r) => r.status === query.status && r.position > after);
    const page = matching.slice(0, limit);
    return {
      rows: page.map(({ position: _, ...row }) => row),
      nextCursor: matching.length > limit ? String(page[page.length - 1].position) : null,
    };
  }

  /** Changes chosen links: where they go, Retry, Use the file's title, Leave out, or back in. */
  async changeRows(user: AuthUser, id: string, dto: ImportRowsDto) {
    const draft = await this.load(user, id, dto.version);
    if (draft.job) throw appError("version_conflict");
    const chosen = draft.rows.filter((r) => dto.rowIds.includes(r.id) && !r.resourceId);
    if (chosen.length !== new Set(dto.rowIds).size) throw appError("not_found");
    const candidates = await candidatesFor(this.prisma, draft.hubId, user.userId);
    const byId = new Map(candidates.map((c) => [c.id, c]));
    const ids = chosen.map((r) => r.id);
    const update = (data: Prisma.ImportRowUpdateManyMutationInput) =>
      this.prisma.importRow.updateMany({ where: { draftId: draft.id, id: { in: ids } }, data });
    switch (dto.action) {
      case "collection": {
        const collection = dto.collectionId ? byId.get(dto.collectionId) : undefined;
        const name = dto.newCollection?.trim();
        if (dto.collectionId ? !collection || name : !name) throw appError("invalid_import");
        // Each link keeps the section its file names, found again in the collection chosen.
        for (const row of chosen)
          await this.prisma.importRow.update({
            where: { id: row.id },
            data: {
              collectionId: collection?.id ?? null,
              newCollection: collection ? null : (name as string),
              ...placeIn(row, collection),
            },
          });
        break;
      }
      case "section": {
        const name = dto.newSection?.trim();
        if (dto.sectionId && name) throw appError("invalid_import");
        for (const row of chosen)
          if (
            !targetKey(row) ||
            (dto.sectionId &&
              !byId.get(row.collectionId ?? "")?.sections.some((s) => s.id === dto.sectionId))
          )
            throw appError("invalid_import");
        await update({ sectionId: dto.sectionId ?? null, newSection: name || null });
        break;
      }
      case "retry":
        await this.lookUpAgain(
          user,
          chosen.flatMap((r) => (r.url ? [r.url] : [])),
        );
        await update({ useFileTitle: false });
        break;
      case "file_title":
        await update({ useFileTitle: true });
        break;
      case "leave_out":
        await update({ leftOut: true });
        break;
      case "restore":
        await update({ leftOut: false });
        break;
    }
    await this.touch(draft.id);
    return this.read(user, id);
  }

  /** From What we found (or Done's "Review them") to Review. */
  async review(user: AuthUser, id: string, version: number) {
    const draft = await this.load(user, id, version);
    if (draft.job) throw appError("version_conflict");
    await this.touch(draft.id, { stage: "review" });
    return this.read(user, id);
  }

  /** Import N links: the worker adds the ready links in batches; Done follows. */
  async commit(user: AuthUser, id: string, version: number) {
    const draft = await this.load(user, id, version);
    if (draft.job) throw appError("version_conflict");
    await this.requireRuns(user, draft.hubId);
    const counts = countsOf(
      await rowStates(
        this.prisma,
        draft,
        await candidatesFor(this.prisma, draft.hubId, user.userId),
      ),
    );
    if (!counts.ready) throw appError("invalid_import");
    await this.touch(draft.id, { job: "commit", jobAttempts: 0, failedJob: null });
    return this.read(user, id);
  }

  /** Undo import: the worker takes this import's links back out, then what it made, if empty (Q8). */
  async undo(user: AuthUser, id: string, version: number) {
    const draft = await this.load(user, id, version);
    if (draft.job || !draft.undoable || !draft.rows.some((r) => r.resourceId))
      throw appError("version_conflict");
    await this.requireRuns(user, draft.hubId);
    await this.touch(draft.id, { job: "undo", jobAttempts: 0, failedJob: null, undoneLinks: 0 });
    return this.read(user, id);
  }

  /** Cancel: the import is forgotten; links it already added stay where they are. */
  async discard(user: AuthUser, id: string, version: number) {
    const draft = await this.load(user, id, version);
    if (draft.job) throw appError("version_conflict");
    await this.prisma.importDraft.delete({ where: { id: draft.id } });
    return { id, deleted: true };
  }

  /**
   * One batch of the oldest import's job, under the authority lock, so it never races a person's
   * changes. A batch that fails is rolled back and tried again; after its last attempt the job gives
   * up (failedJob) and the import waits as it was. Returns whether there was work.
   */
  async runJobBatch() {
    const pending = await this.prisma.importDraft.findFirst({
      where: { job: { not: null } },
      select: { id: true },
    });
    if (!pending) return false;
    return this.prisma.withAuthority(async () => {
      const draft = await this.prisma.importDraft.findFirst({
        where: { job: { not: null } },
        orderBy: [{ updatedAt: "asc" }, { id: "asc" }],
        include: {
          rows: { orderBy: { position: "asc" } },
          user: { select: { accountState: true } },
        },
      });
      if (!draft?.job) return false;
      const user = { userId: draft.userId };
      try {
        await this.prisma.withSavepoint(async () => {
          // Only someone who still runs the hub, with an account in use, adds to it.
          if (
            draft.user.accountState !== "active" ||
            !runsHub(await hubRole(this.prisma, draft.userId, draft.hubId))
          )
            throw appError("forbidden");
          if (draft.job === "commit") await this.commitBatch(user, draft);
          else await this.undoBatch(user, draft);
        });
      } catch (error) {
        emitEvent("imports.job_failed", { "error.class": errorClass(error) }, "warn");
        const attempts = draft.jobAttempts + 1;
        await this.prisma.importDraft.update({
          where: { id: draft.id },
          data:
            attempts >= IMPORT_JOB_ATTEMPTS
              ? { job: null, failedJob: draft.job, jobAttempts: attempts }
              : { jobAttempts: attempts },
        });
      }
      return true;
    });
  }

  private async commitBatch(user: AuthUser, draft: LoadedDraft) {
    const candidates = await candidatesFor(this.prisma, draft.hubId, user.userId);
    const states = await rowStates(this.prisma, draft, candidates);
    const ready = new Set(states.filter((s) => s.status === "ready").map((s) => s.id));
    const batch = draft.rows.filter((r) => ready.has(r.id)).slice(0, IMPORT_BATCH);
    if (!batch.length) return this.finishCommit(user, draft, candidates);
    const descriptions = draft.descriptions as Descriptions;
    // Collections and sections this import makes are found again by name, so a later batch or a
    // retry adds to them rather than making a second one; only while they can still be written into
    // (rowStates holds back the rows of one that can't).
    const made = await this.madeCollections(draft, candidates);
    const groups = new Map<string, { collectionId: string; rows: ImportRow[] }>();
    for (const row of batch) {
      let collectionId = row.collectionId;
      if (!collectionId) {
        const name = row.newCollection as string;
        collectionId = made.get(name.toLocaleLowerCase()) ?? null;
        if (!collectionId) {
          const created = await this.collections.createInHub(user, draft.hubId, {
            title: name,
            description: collectionAbout(descriptions, row.folder) || undefined,
            visibility: await newCollectionRead(this.prisma, draft.hubId),
          });
          collectionId = created.id;
          made.set(name.toLocaleLowerCase(), created.id);
          draft.madeCollections.push(created.id);
          await this.prisma.importDraft.update({
            where: { id: draft.id },
            data: { madeCollections: draft.madeCollections },
          });
        }
      }
      const group = groups.get(collectionId) ?? { collectionId, rows: [] };
      group.rows.push(row);
      groups.set(collectionId, group);
    }
    let added = 0;
    for (const { collectionId, rows } of groups.values())
      added += await this.addToCollection(user, draft, collectionId, rows, descriptions);
    // Links that turned out to be in their collection already are left for Review; a batch that adds
    // nothing has no more to add, so the commit ends rather than picking them again.
    if (!added) return this.finishCommit(user, draft, candidates);
  }

  /**
   * Adds a batch's links to one collection: each at the end of its section, or above the sections.
   * New sections are made at the end first; every later item moves down once for all the links.
   */
  private async addToCollection(
    user: AuthUser,
    draft: LoadedDraft,
    collectionId: string,
    rows: ImportRow[],
    descriptions: Descriptions,
  ) {
    const collection = await this.prisma.collection.findFirstOrThrow({
      where: { id: collectionId, hubId: draft.hubId },
      select: { id: true, hubId: true },
    });
    const items = () =>
      this.prisma.resource.findMany({
        where: { collectionId, collection: { hubId: draft.hubId } },
        select: { id: true, kind: true, url: true, position: true, titleOverride: true },
        orderBy: { position: "asc" },
      });
    let existing = await items();
    const headingFor = new Map<ImportRow, string | null>();
    for (const row of rows) {
      if (row.sectionId) headingFor.set(row, row.sectionId);
      else if (!row.newSection) headingFor.set(row, null);
      else {
        const name = row.newSection.toLocaleLowerCase();
        let heading = existing.find(
          (r) => r.kind === "heading" && (r.titleOverride ?? "").toLocaleLowerCase() === name,
        );
        if (!heading) {
          heading = await this.makeSection(
            user,
            draft,
            collection,
            row.newSection,
            sectionAbout(descriptions, row.folder, row.section),
            (existing.at(-1)?.position ?? -1) + 1,
          );
          existing = await items();
        }
        headingFor.set(row, heading.id);
      }
    }
    // A link this collection already holds (added since the batch was read) is left for Review.
    const held = new Set(existing.flatMap((r) => (r.url ? [r.url] : [])));
    const end = (existing.at(-1)?.position ?? -1) + 1;
    const headings = existing.filter((r) => r.kind === "heading");
    const slotOf = (headingId: string | null) => {
      if (!headingId) return headings[0]?.position ?? end;
      const at = headings.findIndex((h) => h.id === headingId);
      if (at < 0) throw appError("invalid_import");
      return headings[at + 1]?.position ?? end;
    };
    const slots = new Map<number, ImportRow[]>();
    for (const row of rows) {
      if (held.has(row.url as string)) continue;
      held.add(row.url as string);
      const at = slotOf(headingFor.get(row) ?? null);
      slots.set(at, [...(slots.get(at) ?? []), row]);
    }
    const insertions = [...slots].sort(([a], [b]) => a - b);
    const shifts = existing.flatMap((item) => {
      const count = insertions.reduce(
        (n, [at, list]) => n + (at <= item.position ? list.length : 0),
        0,
      );
      return count ? [{ id: item.id, position: item.position + count, temporary: 0 }] : [];
    });
    if (shifts.length) {
      // Temporary positions avoid every current and final one, so each step keeps positions unique.
      const occupied = new Set([
        ...existing.map((r) => r.position),
        ...shifts.map((r) => r.position),
      ]);
      let temporary = 0;
      for (const shift of shifts) {
        while (occupied.has(temporary)) temporary++;
        shift.temporary = temporary++;
      }
      const changes = JSON.stringify(shifts);
      await this.prisma.$executeRaw`
        UPDATE resources AS r SET position = changes.temporary
        FROM jsonb_to_recordset(${changes}::jsonb) AS changes(id uuid, position integer, temporary integer)
        WHERE r.id = changes.id AND r.collection_id = ${collectionId}::uuid`;
      await this.prisma.$executeRaw`
        UPDATE resources AS r SET position = changes.position, version = r.version + 1
        FROM jsonb_to_recordset(${changes}::jsonb) AS changes(id uuid, position integer)
        WHERE r.id = changes.id AND r.collection_id = ${collectionId}::uuid`;
    }
    let offset = 0;
    for (const [at, list] of insertions)
      for (const row of list) {
        const resource = await this.resources.insertExternal(
          collection,
          user,
          row.url as string,
          row.tags,
          at + offset++,
          row.note || undefined,
        );
        // The file's title only when the page couldn't be reached (Use the file's title).
        if (row.useFileTitle && row.fileTitle)
          await this.prisma.resource.update({
            where: { id: resource.id },
            data: { titleOverride: row.fileTitle },
          });
        await this.prisma.importRow.update({
          where: { id: row.id },
          data: { resourceId: resource.id },
        });
      }
    return offset;
  }

  private async makeSection(
    user: AuthUser,
    draft: LoadedDraft,
    collection: { id: string; hubId: string },
    title: string,
    description: string | undefined,
    position: number,
  ) {
    const heading = await this.prisma.resource.create({
      data: {
        collectionId: collection.id,
        kind: "heading",
        titleOverride: title,
        sectionDescription: description?.slice(0, 500) || null,
        position,
        addedByUserId: user.userId,
      },
      select: { id: true, kind: true, url: true, position: true, titleOverride: true },
    });
    await this.resources.record(collection, user, "item.section_added", heading.id);
    draft.madeSections.push(heading.id);
    await this.prisma.importDraft.update({
      where: { id: draft.id },
      data: { madeSections: draft.madeSections },
    });
    return heading;
  }

  /**
   * Every ready link is in: the sections the file lists with no links, a batch at a time, then Done.
   * A section is made only in a collection this import's links from its folder went into and that
   * can still be written into; one already there by name is skipped, so each batch moves on.
   */
  private async finishCommit(user: AuthUser, draft: LoadedDraft, candidates: ImportCandidate[]) {
    const descriptions = draft.descriptions as Descriptions;
    const made = await this.madeCollections(draft, candidates);
    const sectionsOf = new Map(
      candidates.map((c) => [c.id, new Set(c.sections.map((s) => s.title.toLocaleLowerCase()))]),
    );
    let making = 0;
    for (const { folder, section } of draft.emptySections as EmptySection[]) {
      const row = draft.rows.find((r) => r.folder === folder && r.resourceId);
      const collectionId =
        row?.collectionId ?? made.get((row?.newCollection ?? "").toLocaleLowerCase());
      const names = collectionId ? sectionsOf.get(collectionId) : undefined;
      const name = section.toLocaleLowerCase();
      if (!collectionId || !names || names.has(name)) continue;
      // The rest wait for the next batch, which finds these made and moves past them.
      if (making++ === IMPORT_BATCH) return;
      names.add(name);
      const end = await this.prisma.resource.aggregate({
        where: { collectionId },
        _max: { position: true },
      });
      await this.makeSection(
        user,
        draft,
        { id: collectionId, hubId: draft.hubId },
        section,
        sectionAbout(descriptions, folder, section),
        (end._max.position ?? -1) + 1,
      );
    }
    const added = draft.rows.flatMap((r) => (r.resourceId ? [r.resourceId] : []));
    const into = await this.prisma.resource.findMany({
      where: { id: { in: added } },
      distinct: ["collectionId"],
      select: { collectionId: true },
    });
    await recordAudit(this.prisma as unknown as Prisma.TransactionClient, {
      hubId: draft.hubId,
      actorUserId: user.userId,
      action: "import.complete",
      facts: {
        source: draft.sourceKind as ImportSourceKind,
        links: added.length,
        collections: into.length,
        madeCollections: draft.madeCollections.length,
        madeSections: draft.madeSections.length,
        attention: countsOf(await rowStates(this.prisma, draft, candidates)).attention,
      },
    });
    // Undo stays as it was: a later import has already ended it (Q8).
    await this.touch(draft.id, { job: null, stage: "done", jobAttempts: 0 });
    await notify(this.prisma, [user.userId], { kind: "import_done", hubId: draft.hubId });
  }

  /** Takes a batch of this import's links back out, by the resources it made, edited or not. */
  private async undoBatch(user: AuthUser, draft: LoadedDraft) {
    const batch = draft.rows.filter((r) => r.resourceId).slice(0, IMPORT_BATCH);
    if (!batch.length) return this.finishUndo(user, draft);
    const present = await this.prisma.resource.findMany({
      where: {
        id: { in: batch.map((r) => r.resourceId as string) },
        collection: { hubId: draft.hubId },
      },
      select: { id: true, collectionId: true },
    });
    for (const resource of present)
      await this.resources.remove(resource.collectionId, resource.id, user);
    await this.prisma.importRow.updateMany({
      where: { draftId: draft.id, id: { in: batch.map((r) => r.id) } },
      data: { resourceId: null },
    });
    await this.prisma.importDraft.update({
      where: { id: draft.id },
      data: { undoneLinks: { increment: present.length } },
    });
  }

  /**
   * Then the sections and collections it made, only if they are now empty. A collection stays when
   * it is its hub's only one, or anyone else may have found it: it was announced, or has a share, an
   * invitation, a save, a comment or a reference.
   */
  private async finishUndo(user: AuthUser, draft: LoadedDraft) {
    const headings = await this.prisma.resource.findMany({
      where: {
        id: { in: draft.madeSections },
        kind: "heading",
        collection: { hubId: draft.hubId },
      },
      select: { id: true, collectionId: true, position: true },
    });
    for (const heading of headings) {
      const next = await this.prisma.resource.findFirst({
        where: { collectionId: heading.collectionId, position: { gt: heading.position } },
        orderBy: { position: "asc" },
        select: { kind: true },
      });
      if (!next || next.kind === "heading")
        await this.resources.remove(heading.collectionId, heading.id, user);
    }
    const collections = await this.prisma.collection.findMany({
      where: { id: { in: draft.madeCollections }, hubId: draft.hubId },
      select: {
        id: true,
        publishedAt: true,
        _count: {
          select: {
            resources: true,
            linkedBy: true,
            shares: true,
            invitations: true,
            saves: true,
            comments: true,
          },
        },
      },
    });
    // The ones kept stay this import's, so importing again fills them rather than making another.
    const kept: string[] = [];
    for (const c of collections) {
      const inHub = await this.prisma.collection.count({ where: { hubId: draft.hubId } });
      // Kept once anyone else may have found it: announced, shared, saved, discussed or linked to.
      if (c.publishedAt || Object.values(c._count).some(Boolean) || inHub <= 1) kept.push(c.id);
      else await this.collections.remove(c.id, user);
    }
    await recordAudit(this.prisma as unknown as Prisma.TransactionClient, {
      hubId: draft.hubId,
      actorUserId: user.userId,
      action: "import.undo",
      facts: {
        links: draft.undoneLinks,
        removedCollections: collections.length - kept.length,
        keptCollections: kept.length,
      },
    });
    await this.touch(draft.id, {
      job: null,
      stage: "review",
      jobAttempts: 0,
      madeCollections: kept,
      madeSections: [],
    });
  }

  /**
   * An import is ready to review once every link in it has been looked up: its person is told once,
   * with how many are ready and how many need attention. The worker checks open imports each minute,
   * a page at a time, so one that never settles holds up none.
   */
  async notifyReadyDrafts() {
    let after = "00000000-0000-0000-0000-000000000000";
    for (;;) {
      const drafts = await this.prisma.$queryRaw<{ id: string; user_id: string }[]>`
        SELECT d.id, d.user_id FROM import_drafts d
        WHERE d.stage = 'found' AND d.expires_at > now() AND d.id > ${after}::uuid
          AND NOT EXISTS (SELECT 1 FROM notifications n
            WHERE n.recipient_user_id = d.user_id AND n.dedupe_key = 'import-ready:' || d.id::text)
        ORDER BY d.id LIMIT 50`;
      for (const { id, user_id: userId } of drafts) {
        // An import its person can no longer open (they stopped running its hub) is not news.
        const draft = await this.load({ userId }, id).catch(() => null);
        if (!draft) continue;
        const counts = countsOf(
          await rowStates(
            this.prisma,
            draft,
            await candidatesFor(this.prisma, draft.hubId, userId),
          ),
        );
        if (counts.checking > 0) continue;
        await notify(this.prisma, [userId], {
          kind: "import_ready",
          hubId: draft.hubId,
          detail: { importId: id, ready: counts.ready, attention: counts.attention },
          dedupeKey: `import-ready:${id}`,
        });
      }
      if (drafts.length < 50) return;
      after = drafts[drafts.length - 1].id;
    }
  }

  /** The collections this import made that can still be written into, by their lowercase title. */
  private async madeCollections(draft: LoadedDraft, candidates: ImportCandidate[]) {
    const made = new Set(draft.madeCollections);
    return new Map(
      candidates.filter((c) => made.has(c.id)).map((c) => [c.title.toLocaleLowerCase(), c.id]),
    );
  }

  /** A person's unfinished imports in a hub, newest first: not done, or done with links left. */
  private async waiting(user: AuthUser, hubId: string) {
    const rows = await this.prisma.$queryRaw<{ id: string }[]>`
      SELECT d.id FROM import_drafts d
      WHERE d.user_id = ${user.userId}::uuid AND d.hub_id = ${hubId}::uuid AND d.expires_at > now()
        AND (d.stage <> 'done' OR d.job IS NOT NULL OR EXISTS (
          SELECT 1 FROM import_rows r
          WHERE r.draft_id = d.id AND r.resource_id IS NULL AND NOT r.left_out))
      ORDER BY d.created_at DESC, d.id DESC`;
    return rows.map((r) => r.id);
  }

  // Imports are for those who run the hub (Manage › Tools); editors have none.
  private async requireRuns(user: AuthUser, hubId: string) {
    const hub = await this.prisma.hub.findUnique({
      where: { id: hubId },
      select: { deletedAt: true },
    });
    if (!hub || hub.deletedAt || !runsHub(await hubRole(this.prisma, user.userId, hubId)))
      throw appError("forbidden");
  }

  private async load(user: AuthUser, id: string, version?: number): Promise<LoadedDraft> {
    const draft = await this.prisma.importDraft.findFirst({
      where: { id, userId: user.userId, expiresAt: { gt: new Date() } },
      include: { rows: { orderBy: { position: "asc" } } },
    });
    if (!draft) throw appError("not_found");
    // An import in a hub its person no longer runs is out of reach, as if it weren't there.
    const hub = await this.prisma.hub.findUnique({
      where: { id: draft.hubId },
      select: { deletedAt: true },
    });
    if (!hub || hub.deletedAt || !runsHub(await hubRole(this.prisma, user.userId, draft.hubId)))
      throw appError("not_found");
    if (version !== undefined && draft.version !== version) throw appError("version_conflict");
    return draft;
  }

  private async touch(id: string, data: Prisma.ImportDraftUpdateInput = {}) {
    await this.prisma.importDraft.update({
      where: { id },
      data: { ...data, version: { increment: 1 }, expiresAt: expiry() },
    });
  }

  // Retry asks for the pages again, counted against the same daily budget.
  private async lookUpAgain(user: AuthUser, urls: string[]) {
    urls = [...new Set(urls)];
    if (!urls.length) return;
    await this.charge(user, urls.length);
    await requestLinkMetadata(this.prisma, urls);
    await this.prisma.linkMetadata.updateMany({
      where: { url: { in: urls }, state: { not: "ready" }, leaseToken: null },
      data: { state: "pending", attempts: 0, availableAt: new Date() },
    });
  }

  // Page lookups count against a daily budget, so one person's files can't fill the queue.
  private async charge(user: AuthUser, amount: number) {
    if (!amount) return;
    const key = `import-lookups:${user.userId}`;
    const rows = await this.prisma.$queryRaw<
      Array<{ count: number }>
    >`INSERT INTO request_budgets(key,count,expires_at) VALUES(${key},${amount},clock_timestamp()+interval '1 day') ON CONFLICT(key) DO UPDATE SET count=CASE WHEN request_budgets.expires_at<=clock_timestamp() THEN ${amount} ELSE request_budgets.count+${amount} END,expires_at=CASE WHEN request_budgets.expires_at<=clock_timestamp() THEN clock_timestamp()+interval '1 day' ELSE request_budgets.expires_at END WHERE request_budgets.expires_at<=clock_timestamp() OR request_budgets.count+${amount}<=${IMPORT_LOOKUPS_PER_DAY} RETURNING count`;
    if (!rows.length) throw appError("too_many_requests");
  }
}
