import { NextResponse, type NextRequest } from "next/server";
import { env } from "@/lib/env";
import { log } from "@/lib/logger";

/** CORS: permite que el front (Vite, :5173) llame a la API (:3000). */
export function proxy(req: NextRequest) {
  const origin = req.headers.get("origin");
  const allowed = origin && env.corsOrigins.includes(origin) ? origin : null;
  // El navegador también manda Origin en peticiones del MISMO origen (Swagger UI): no es un rechazo.
  if (origin && !allowed && URL.parse(origin)?.host !== req.headers.get("host")) {
    log.warn("proxy.cors", "Origen rechazado por CORS", { origin, method: req.method, path: req.nextUrl.pathname });
  }
  const cors: Record<string, string> = allowed
    ? {
        "Access-Control-Allow-Origin": allowed,
        "Access-Control-Allow-Methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type, Authorization",
        // Sin esto, el front no puede leer la cabecera con el id de la petición.
        "Access-Control-Expose-Headers": "X-Request-Id",
        Vary: "Origin",
      }
    : {};

  if (req.method === "OPTIONS") return new NextResponse(null, { status: 204, headers: cors });

  const res = NextResponse.next();
  for (const [k, v] of Object.entries(cors)) res.headers.set(k, v);
  return res;
}

export const config = { matcher: "/api/:path*" };
