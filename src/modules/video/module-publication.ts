import type { PrismaClient } from "@prisma/client";
import { moduleDraftSchema } from "./module-draft";
import { moduleMediaSchema } from "./module-media-storage";

type PublishInput = {
  draftId: string;
  organizationId: string;
  courseId: string;
  expectedToken: string;
};

export async function publishModuleDraft(prisma: PrismaClient, input: PublishInput) {
  const { draftId, organizationId, courseId, expectedToken } = input;
  return prisma.$transaction(async (tx) => {
    const where = { id: draftId, organizationId, courseId, renderStatus: "READY" as const, renderToken: expectedToken };
    const draft = await tx.courseModuleDraft.findFirst({ where });
    if (!draft) return false;
    if (draft.publishedRenderToken === expectedToken) return true;
    const claimed = await tx.courseModuleDraft.updateMany({ where, data: { publishedRenderToken: expectedToken } });
    if (!claimed.count) return false;

    const { title, recap, scenes } = moduleDraftSchema.parse(draft.content);
    const media = moduleMediaSchema.parse(draft.renderedMedia);
    const moduleId = `studio-${draft.id}`;
    const scope = { organizationId, courseId };
    const uniqueScope = { organizationId_courseId_id: { ...scope, id: moduleId } };
    const latestModule = await tx.courseModule.aggregate({ where: scope, _max: { sortOrder: true } });
    await tx.courseModule.upsert({
      where: uniqueScope,
      create: { ...scope, id: moduleId, title, slug: moduleId, sortOrder: (latestModule._max.sortOrder ?? -1) + 1 },
      update: { title },
    });
    const latestLesson = await tx.videoLesson.aggregate({ where: scope, _max: { sortOrder: true } });
    const lessonContent = {
      title,
      durationSeconds: media.durationSeconds,
      narrationScript: scenes.map(({ narration }) => narration).join("\n\n"),
      renderedMedia: { ...media, recap },
    };
    await tx.videoLesson.upsert({
      where: uniqueScope,
      create: {
        ...scope, id: moduleId, moduleId, slug: moduleId,
        sortOrder: (latestLesson._max.sortOrder ?? -1) + 1, ...lessonContent,
      },
      update: lessonContent,
    });
    return true;
  });
}
