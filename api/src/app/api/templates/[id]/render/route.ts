import { eq } from "drizzle-orm";
import { db } from "@/db";
import { templates } from "@/db/schema";
import { body, handler, HttpError, json, parseId } from "@/lib/http";
import { RenderInput, renderTemplate } from "@/lib/render";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

/** POST /api/templates/{id}/render  { data } -> { html }  (vista previa: sin Chromium) */
export const POST = handler(async (req: Request, { params }: Ctx) => {
  const id = parseId((await params).id);
  const { data } = await body(req, RenderInput);
  const t = await db.query.templates.findFirst({ where: eq(templates.id, id) });
  if (!t) throw new HttpError(404, "Plantilla no encontrada");

  return json({ html: renderTemplate(t, data, { requireAll: false }) });
});
