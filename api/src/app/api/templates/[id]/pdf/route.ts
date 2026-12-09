import { eq } from "drizzle-orm";
import { db } from "@/db";
import { templates } from "@/db/schema";
import { extractPdf, type Extraction } from "@/lib/extract";
import { body, handler, HttpError, json, parseId } from "@/lib/http";
import { htmlToPdf } from "@/lib/pdf";
import { PdfInput, renderTemplate } from "@/lib/render";

export const dynamic = "force-dynamic";
export const runtime = "nodejs"; // Playwright necesita Node (no Edge)

type Ctx = { params: Promise<{ id: string }> };

/**
 * POST /api/templates/{id}/pdf  { data, formats? } -> { filename, pdfBase64, extracted?, extractionError? }
 * Con `formats` se extrae además el contenido del PDF; si eso falla, el PDF se devuelve igual.
 * Si el cliente corta, se cancela la generación y se responde 499 (nadie lo lee: no es un error).
 */
export const POST = handler(async (req: Request, { params }: Ctx) => {
  const id = parseId((await params).id);
  const { data, formats } = await body(req, PdfInput);
  const t = await db.query.templates.findFirst({ where: eq(templates.id, id) });
  if (!t) throw new HttpError(404, "Plantilla no encontrada", "plantilla_no_encontrada");

  const html = renderTemplate(t, data);
  let pdf: Buffer;
  let extraction: Extraction = {};
  try {
    pdf = await htmlToPdf(html, { signal: req.signal, templateId: id });
    if (formats?.length) extraction = await extractPdf(pdf, formats, { signal: req.signal, templateId: id });
  } catch (e) {
    if (req.signal.aborted) return new Response(null, { status: 499 });
    throw e;
  }
  const filename = `${t.name.replace(/[^\p{L}\p{N}_-]+/gu, "_").slice(0, 80) || "documento"}.pdf`;
  return json({ filename, pdfBase64: pdf.toString("base64"), ...extraction });
});
