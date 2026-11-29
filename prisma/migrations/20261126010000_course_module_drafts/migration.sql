CREATE TYPE "ModuleRenderStatus" AS ENUM ('DRAFT', 'QUEUED', 'RENDERING', 'READY', 'FAILED');

CREATE TABLE "CourseModuleDraft" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "courseId" TEXT NOT NULL,
    "content" JSONB NOT NULL,
    "renderStatus" "ModuleRenderStatus" NOT NULL DEFAULT 'DRAFT',
    "renderToken" TEXT,
    "publishedRenderToken" TEXT,
    "renderLeaseUntil" TIMESTAMP(3),
    "renderedMedia" JSONB,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CourseModuleDraft_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "CourseModuleDraft_organizationId_courseId_idx" ON "CourseModuleDraft"("organizationId", "courseId");
CREATE INDEX "CourseModuleDraft_renderStatus_renderLeaseUntil_idx" ON "CourseModuleDraft"("renderStatus", "renderLeaseUntil");

ALTER TABLE "CourseModuleDraft" ADD CONSTRAINT "CourseModuleDraft_organizationId_courseId_fkey" FOREIGN KEY ("organizationId", "courseId") REFERENCES "Course"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "VideoLesson" ADD COLUMN "renderedMedia" JSONB;
