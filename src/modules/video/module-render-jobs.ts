import { randomUUID } from "node:crypto";
import type { Prisma, PrismaClient } from "@prisma/client";
import type { ObjectStorageProvider } from "@/modules/providers/storage/object-storage-provider";
import { moduleDraftSchema } from "./module-draft";
import { renderModule } from "./module-renderer";

function renderJobWhere(now: Date): Prisma.CourseModuleDraftWhereInput {
  return { OR: [{ renderStatus: "QUEUED" }, { renderStatus: "RENDERING", renderLeaseUntil: { lte: now } }] };
}

export async function processNextModuleRender(
  prisma: PrismaClient,
  storage: ObjectStorageProvider,
  render: typeof renderModule = renderModule,
) {
  const now = new Date();
  const eligible = renderJobWhere(now);
  const draft = await prisma.courseModuleDraft.findFirst({ where: eligible, orderBy: { updatedAt: "asc" } });
  if (!draft) return false;
  const token = randomUUID();
  const claim = await prisma.courseModuleDraft.updateMany({
    where: { id: draft.id, updatedAt: draft.updatedAt, ...eligible },
    data: { renderStatus: "RENDERING", renderToken: token, renderLeaseUntil: new Date(now.getTime() + 30 * 60_000) },
  });
  if (!claim.count) return false;

  const prefix = `org/${draft.organizationId}/module-media/${draft.id}/${token}`;
  const videoKey = `${prefix}/module.mp4`;
  const audioKey = `${prefix}/narration.mp3`;
  const captionsKey = `${prefix}/captions.vtt`;
  const written: string[] = [];
  const owned = { id: draft.id, renderStatus: "RENDERING" as const, renderToken: token };
  async function discardObjects() {
    for (const key of written) {
      try {
        await storage.deleteObject(key);
      } catch {
        console.error("Could not remove incomplete module render object", { draftId: owned.id, key });
      }
    }
  }

  let result: Awaited<ReturnType<typeof renderModule>>;
  try {
    result = await render(moduleDraftSchema.parse(draft.content));
    for (const [key, contentType, body] of [
      [videoKey, "video/mp4", result.video],
      [audioKey, "audio/mpeg", result.audio],
      [captionsKey, "text/vtt; charset=utf-8", result.captions],
    ] as const) {
      await storage.putObject({ key, contentType, body });
      written.push(key);
    }
  } catch (error) {
    // Child process errors can contain command output; only report safe metadata.
    console.error("Module render failed", { draftId: draft.id, errorType: error instanceof Error ? error.name : typeof error });
    try {
      await prisma.courseModuleDraft.updateMany({
        where: owned,
        data: { renderStatus: "FAILED", renderLeaseUntil: null },
      });
    } finally {
      await discardObjects();
    }
    return true;
  }

  // If the database outcome is unknown, the files may already be publishable.
  const saved = await prisma.courseModuleDraft.updateMany({
    where: owned,
    data: { renderStatus: "READY", renderLeaseUntil: null, renderedMedia: { videoKey, audioKey, captionsKey, durationSeconds: result.durationSeconds } },
  });
  if (!saved.count) await discardObjects();
  return true;
}
