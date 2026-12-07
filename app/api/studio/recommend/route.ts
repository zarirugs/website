import type { NextRequest } from "next/server";
import { handleStudioRequest } from "@/lib/studio/server";

export function POST(request: NextRequest) {
  return handleStudioRequest(request, "recommend");
}
