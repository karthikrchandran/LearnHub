import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import { createPrismaClient } from "@/lib/prisma";
import { createR2ObjectStorageProvider } from "@/modules/providers/storage/r2-object-storage-provider";
import { moduleMediaSchema, signModuleMedia } from "./module-media-storage";
import { publishModuleDraft } from "./module-publication";
import { processNextModuleRender } from "./module-render-jobs";
import { renderModule } from "./module-renderer";

const databaseUrl = process.env.LEARNHUB_MODULE_TEST_DATABASE_URL;

it.skipIf(!databaseUrl)("retries a failed render, publishes privately, and keeps the published version when a new render fails", async () => {
  const prisma = createPrismaClient({ databaseUrl });
  const slug = `module-test-${randomUUID()}`;
  const objects = new Map<string, number>();
  const storage = createR2ObjectStorageProvider({
    accountId: "test",
    accessKeyId: "test",
    secretAccessKey: "test",
    bucketName: "test",
    fetch: async (url, init) => {
      if (init?.method !== "PUT") throw new Error("Unexpected storage request");
      objects.set(new URL(String(url)).pathname, new Headers(init.headers).get("content-type")?.length ?? 0);
      return new Response(null, { status: 201 });
    },
  });
  try {
    const org = await prisma.organization.create({ data: { name: "Module test", slug } });
    const course = await prisma.course.create({
      data: { organizationId: org.id, title: "Test", slug: "test", type: "NATIVE_VIDEO" },
    });
    const content = {
      title: "Make feedback specific",
      scenes: [{ heading: "Example", narration: "Describe what happened." }],
      recap: ["Use a real example."],
    };
    const draft = await prisma.courseModuleDraft.create({
      data: { organizationId: org.id, courseId: course.id, content, renderStatus: "QUEUED" },
    });
    const readDraft = () => prisma.courseModuleDraft.findUniqueOrThrow({ where: { id: draft.id } });
    const failRender = async () => { throw new Error("Simulated renderer failure"); };
    expect(await processNextModuleRender(prisma, storage, failRender)).toBe(true);
    expect(await readDraft()).toMatchObject({ renderStatus: "FAILED", content });
    expect(await prisma.videoLesson.count({ where: { courseId: course.id } })).toBe(0);

    await prisma.courseModuleDraft.update({ where: { id: draft.id }, data: { renderStatus: "QUEUED" } });
    const render = process.env.LEARNHUB_MODULE_TEST_REAL_RENDER === "1" ? renderModule : async () => ({
      video: Buffer.from("video"), audio: Buffer.from("audio"), captions: "WEBVTT\n\n", durationSeconds: 2,
    });
    expect(await processNextModuleRender(prisma, storage, render)).toBe(true);
    const ready = await readDraft();
    expect(ready.renderStatus).toBe("READY");
    const media = moduleMediaSchema.parse(ready.renderedMedia);
    const { audioUrl, playbackUrl, captionsUrl } = await signModuleMedia(media, storage);
    for (const url of [audioUrl, playbackUrl, captionsUrl]) {
      expect(objects.get(new URL(url).pathname)).toBeGreaterThan(0);
      expect(new URL(url).searchParams.has("X-Amz-Signature")).toBe(true);
    }
    if (!ready.renderToken) throw new Error("Missing render token");
    const input = { draftId: draft.id, courseId: course.id, organizationId: org.id, expectedToken: ready.renderToken };
    expect(await publishModuleDraft(prisma, { ...input, organizationId: "another-organization" })).toBe(false);
    expect(await publishModuleDraft(prisma, input)).toBe(true);
    expect(await publishModuleDraft(prisma, input)).toBe(true);
    const readLessons = () => prisma.videoLesson.findMany({ where: { courseId: course.id } });
    const lessons = await readLessons();
    expect(lessons).toHaveLength(1);
    expect(lessons[0]).toMatchObject({
      title: content.title,
      providerPlaybackId: null,
      renderedMedia: { ...media, recap: content.recap },
    });

    await prisma.courseModuleDraft.update({
      where: { id: draft.id },
      data: { content: { ...content, title: "Edited" }, renderStatus: "QUEUED", renderToken: null },
    });
    expect(await processNextModuleRender(prisma, storage, failRender)).toBe(true);
    expect(await publishModuleDraft(prisma, input)).toBe(false);
    expect(await readLessons()).toEqual(lessons);
  } finally {
    await prisma.organization.deleteMany({ where: { slug } });
    await prisma.$disconnect();
  }
}, 120_000);
