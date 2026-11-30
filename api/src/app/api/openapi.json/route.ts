import { handler } from "@/lib/http";
import { buildOpenApi } from "@/lib/openapi";

export const dynamic = "force-dynamic";
export const GET = handler(async () => Response.json(buildOpenApi()), { okLevel: "debug" });
