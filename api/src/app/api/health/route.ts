import { checkDb } from "@/lib/health";
import { handler, json } from "@/lib/http";
import { chromiumStatus } from "@/lib/pdf";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * 200 `{ status: "ok" }` si la BD responde; 503 si no. Chromium solo se informa (no se arranca):
 * se lanza con el primer PDF y se relanza solo, así que no decide el estado.
 */
export const GET = handler(
  async () => {
    const dbOk = await checkDb(2000); // menos que el timeout (3 s) del healthcheck de Docker
    const chromium = chromiumStatus();
    return dbOk
      ? json({ status: "ok", db: "ok", chromium })
      : json({ status: "error", db: "error", chromium, detail: "Base de datos no disponible" }, 503);
  },
  { okLevel: "debug" }, // Docker pregunta cada 15 s
);
