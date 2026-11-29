"use server";

import { revalidatePath } from "next/cache";
import { getEnv } from "@/lib/env";
import { requireOrganizationUsersAdminBySlug } from "@/lib/auth/guards";
import { getMediaProviderReadiness } from "@/modules/providers/media-provider-readiness";
import { ModuleDraftValidationError, parseModuleDraft } from "@/modules/video/module-draft";
import { publishModuleDraft } from "@/modules/video/module-publication";
import { createPrismaVideoRepository } from "@/modules/video/prisma-repository";
import { createVideoContentActions } from "@/modules/video/server-actions";

async function getContext(slug: string, courseSlug: string) {
  const { context, organizationId } = await requireOrganizationUsersAdminBySlug(slug);
  const { prisma } = await import("@/lib/prisma");
  const course = await prisma.course.findFirst({
    where: {
      organizationId,
      slug: courseSlug,
      type: "NATIVE_VIDEO",
    },
    select: { id: true },
  });

  if (!course) {
    throw new Error("Native video course not found");
  }

  return {
    actorId: context.userId,
    organizationId,
    courseId: course.id,
  };
}

async function createActions() {
  const { prisma } = await import("@/lib/prisma");

  return createVideoContentActions({
    getContext,
    repository: createPrismaVideoRepository(prisma),
  });
}

function refreshContent(slug: string, courseSlug: string) {
  revalidatePath(`/org/${encodeURIComponent(slug)}/admin/courses/${encodeURIComponent(courseSlug)}/content`);
}

export async function createLessonFormAction(slug: string, courseSlug: string, formData: FormData) {
  return (await createActions()).createLesson(slug, courseSlug, formData);
}

export async function saveModuleDraftFormAction(
  slug: string,
  courseSlug: string,
  draftId: string | null,
  _previous: { message: string; error?: boolean },
  formData: FormData,
) {
  const { organizationId, courseId } = await getContext(slug, courseSlug);
  let content;
  try {
    content = parseModuleDraft(formData);
  } catch (error) {
    if (!(error instanceof ModuleDraftValidationError)) throw error;
    return { error: true, message: error.message };
  }
  const { prisma } = await import("@/lib/prisma");
  if (draftId) {
    const result = await prisma.courseModuleDraft.updateMany({
      where: { id: draftId, organizationId, courseId },
      data: { content, renderStatus: "DRAFT", renderToken: null, renderLeaseUntil: null },
    });
    if (!result.count) return { error: true, message: "Module draft not found in this course." };
  } else {
    await prisma.courseModuleDraft.create({ data: { organizationId, courseId, content } });
  }
  refreshContent(slug, courseSlug);
  return { message: "Module draft saved." };
}

export async function queueModuleRenderAction(slug: string, courseSlug: string, draftId: string) {
  const { organizationId, courseId } = await getContext(slug, courseSlug);
  if (!getMediaProviderReadiness(getEnv()).r2.configured) {
    return { error: true, message: "An operator must configure private media storage before you can render." };
  }
  const { prisma } = await import("@/lib/prisma");
  const queued = await prisma.courseModuleDraft.updateMany({
    where: { id: draftId, organizationId, courseId, renderStatus: { in: ["DRAFT", "FAILED"] } },
    data: { renderStatus: "QUEUED", renderLeaseUntil: null, renderToken: null },
  });
  if (!queued.count) return { error: true, message: "This draft is not eligible for rendering. Refresh and try again." };
  refreshContent(slug, courseSlug);
  return { message: "Media generation queued." };
}

export async function publishModuleDraftAction(slug: string, courseSlug: string, draftId: string, expectedToken: string) {
  const { organizationId, courseId } = await getContext(slug, courseSlug);
  const { prisma } = await import("@/lib/prisma");
  const published = await publishModuleDraft(prisma, { draftId, organizationId, courseId, expectedToken });
  if (!published) return { error: true, message: "The draft changed after this preview. Refresh and preview the current render." };
  refreshContent(slug, courseSlug);
  return { message: "Module published." };
}

export async function replaceChaptersFormAction(slug: string, courseSlug: string, formData: FormData) {
  return (await createActions()).replaceChapters(slug, courseSlug, formData);
}

export async function replaceTranscriptFormAction(slug: string, courseSlug: string, formData: FormData) {
  return (await createActions()).replaceTranscript(slug, courseSlug, formData);
}
