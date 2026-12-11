import type { LiteParse, ParseResult } from "@llamaindex/liteparse";
import { log } from "./logger";
import type { PdfExtracted, PdfFormat } from "./schemas";

/**
 * PDF -> markdown / texto / JSON con LiteParse (PDFium nativo).
 *
 * - SIN OCR y sin red: los PDF los generamos nosotros y ya traen capa de texto.
 * - El parseo corre en UN proceso hijo (`poolSize: 1`): no bloquea el event loop y, si pasa de
 *   PARSE_TIMEOUT_MS, la librería lo mata y levanta otro.
 * - De UNO en uno, en cola propia (aparte de los 3 cupos de Chromium). Un parseo ya empezado no
 *   se puede abortar: la petición deja de esperarlo, pero el siguiente aguarda a que termine.
 * - Plazo total por petición (cola + parseo); vencido, se responde sin el contenido.
 * - LÍMITE DE DISEÑO: con `formats` la respuesta (PDF incluido) espera a la extracción, como mucho
 *   TOTAL_TIMEOUT_MS; la cola es compartida, así que los parseos de otras peticiones también cuentan.
 * - UN solo parseo en modo markdown sirve para los tres formatos (el texto y los elementos de
 *   cada página son los mismos que en los modos "text" y "json").
 */
const TOTAL_TIMEOUT_MS = 5_000;
const PARSE_TIMEOUT_MS = 4_000; // menor que el total: deja margen para la cola y el arranque del proceso
const MAX_PAGES = 200;

type Parser = Pick<LiteParse, "parse">;
const g = globalThis as unknown as { liteparse?: Promise<Parser>; liteparseQueue?: Promise<unknown> };

function getParser(): Promise<Parser> {
  if (!g.liteparse) {
    // Import dinámico: si el binario nativo no carga, falla la extracción y no el PDF.
    g.liteparse = import("@llamaindex/liteparse").then(
      ({ LiteParse }) =>
        new LiteParse({
          outputFormat: "markdown",
          ocrEnabled: false,
          imageMode: "off",
          keepHeadersFooters: true, // el encabezado y el pie son parte del documento
          maxPages: MAX_PAGES,
          quiet: true, // el proceso hijo hereda stdout: que no escriba nada del documento
          poolSize: 1,
          parseTimeoutMs: PARSE_TIMEOUT_MS,
        }),
    );
    // Olvidar la promesa fallida solo permite reintentar si falló el constructor. Si falló CARGAR
    // el binario, Node cachea el error del módulo: seguirá fallando hasta reiniciar el proceso.
    g.liteparse.catch(() => (g.liteparse = undefined));
  }
  return g.liteparse;
}

/** Cola de a uno. Quien se canceló mientras esperaba no llega a parsear. */
function enqueue(pdf: Buffer, signal: AbortSignal): Promise<ParseResult> {
  const job = (g.liteparseQueue ?? Promise.resolve()).then(async () => {
    signal.throwIfAborted();
    const parser = await getParser();
    signal.throwIfAborted();
    return parser.parse(pdf);
  });
  g.liteparseQueue = job.catch(() => {});
  return job;
}

/** `parse` + plazo/cancelación: al saltar la señal se deja de esperar. */
async function parseWithSignal(pdf: Buffer, signal: AbortSignal): Promise<ParseResult> {
  signal.throwIfAborted();
  let onAbort = () => {};
  const aborted = new Promise<never>((_, reject) => {
    onAbort = () => reject(signal.reason);
    signal.addEventListener("abort", onAbort, { once: true });
  });
  try {
    return await Promise.race([enqueue(pdf, signal), aborted]);
  } finally {
    signal.removeEventListener("abort", onAbort);
  }
}

const toFormat: Record<PdfFormat, (r: ParseResult) => string> = {
  markdown: (r) => r.text,
  text: (r) => r.pages.map((p) => p.text).join("\n\n"),
  json: (r) =>
    JSON.stringify(
      {
        pages: r.pages.map((p) => ({
          page: p.pageNum,
          width: p.width,
          height: p.height,
          textItems: p.textItems.map(({ text, x, y, width, height, fontName, fontSize }) => ({
            text, x, y, width, height, fontName, fontSize,
          })),
        })),
      },
      null,
      2,
    ),
};

export type Extraction = { extracted?: PdfExtracted; extractionError?: string };
type ExtractOptions = { signal?: AbortSignal; timeoutMs?: number; templateId?: number };

/**
 * Nunca falla por culpa de la extracción (devuelve `extractionError`: el PDF ya está hecho).
 * Solo rechaza, con `signal.reason`, si el cliente canceló.
 */
export async function extractPdf(
  pdf: Buffer,
  formats: PdfFormat[],
  { signal, timeoutMs = TOTAL_TIMEOUT_MS, templateId }: ExtractOptions = {},
): Promise<Extraction> {
  const start = Date.now();
  const deadline = AbortSignal.timeout(timeoutMs);
  try {
    const result = await parseWithSignal(pdf, signal ? AbortSignal.any([signal, deadline]) : deadline);
    signal?.throwIfAborted();
    const extracted: PdfExtracted = {};
    for (const format of new Set(formats)) extracted[format] = toFormat[format](result);

    const paginas = result.pages.length;
    log.info("pdf.extract", "Contenido extraído", { templateId, ms: Date.now() - start, paginas });
    if (result.totalPages <= paginas) return { extracted };
    log.warn("pdf.extract", "Extracción recortada", { templateId, paginas, total: result.totalPages });
    return { extracted, extractionError: `Solo se extrajo el contenido de las primeras ${paginas} páginas` };
  } catch (err) {
    const fields = { templateId, ms: Date.now() - start };
    if (signal?.aborted) {
      log.info("pdf.extract", "Extracción cancelada por el cliente", fields);
      signal.throwIfAborted();
    }
    const timeout = deadline.aborted || (err instanceof Error && err.name === "ParseTimeoutError");
    log.warn("pdf.extract", timeout ? "Timeout extrayendo contenido" : "Fallo extrayendo contenido", { ...fields, err });
    return {
      extractionError: timeout
        ? "La extracción del contenido tardó demasiado"
        : "No se pudo extraer el contenido del PDF",
    };
  }
}
