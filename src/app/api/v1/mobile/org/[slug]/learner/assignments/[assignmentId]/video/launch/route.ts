import { createPrismaRuntimeRouteRepository } from "@/modules/runtime/prisma-repository";
import { requireLearnerLaunchAssignment, RuntimeRouteError } from "@/modules/runtime/runtime-route-service";
import { createPrismaVideoRepository } from "@/modules/video/prisma-repository";
import { launchVideoRuntime } from "@/modules/video/video-runtime";
import { mobileApiErrorResponse, requireMobileApiContext, toMobileMembershipContext } from "@/modules/mobile/mobile-api-auth";
import { MuxPlaybackConfigurationError } from "@/modules/video/mux-playback";
import { ModuleMediaConfigurationError, resolveVideoRuntimePlayback } from "@/modules/video/module-media-storage";

type RouteContext = { params: Promise<{ slug: string; assignmentId: string }> };

export async function GET(request: Request, { params }: RouteContext): Promise<Response> {
  try {
    const { slug, assignmentId } = await params;
    const context = await requireMobileApiContext(request, slug, "LEARNER");
    const { prisma } = await import("@/lib/prisma");
    const actor = toMobileMembershipContext(context);

    await requireLearnerLaunchAssignment({
      organizationId: context.organizationId,
      assignmentId,
      expectedCourseType: "NATIVE_VIDEO",
      actor,
      repository: createPrismaRuntimeRouteRepository(prisma),
    });

    const runtime = await launchVideoRuntime(
      { organizationId: context.organizationId, assignmentId },
      createPrismaVideoRepository(prisma),
    );
    return Response.json(await resolveVideoRuntimePlayback(runtime), { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    if (error instanceof MuxPlaybackConfigurationError || error instanceof ModuleMediaConfigurationError) {
      return Response.json({ error: { code: "MEDIA_NOT_CONFIGURED", message: error.message } }, { status: 503 });
    }

    if (error instanceof RuntimeRouteError) {
      return Response.json({ error: { code: "RUNTIME_ERROR", message: error.message } }, { status: error.status });
    }

    return mobileApiErrorResponse(error);
  }
}