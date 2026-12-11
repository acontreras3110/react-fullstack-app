import { LiteParse } from "@llamaindex/liteparse";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import * as list from "@/app/api/templates/route";
import * as pdf from "@/app/api/templates/[id]/pdf/route";
import { extractPdf } from "@/lib/extract";

type Parser = { parse: (pdf: Buffer) => Promise<unknown>; close?: () => void };
const g = globalThis as unknown as { liteparse?: Promise<Parser>; liteparseQueue?: Promise<unknown>; browser?: unknown };

/** PDF mínimo (sin Chromium) para probar LiteParse de verdad; todas las páginas repiten `text`. */
function tinyPdf(text: string, pages = 1): Buffer {
  const stream = `BT /F1 24 Tf 72 700 Td (${text}) Tj ET`;
  const objects = [
    "<</Type/Catalog/Pages 2 0 R>>",
    `<</Type/Pages/Kids[${Array.from({ length: pages }, (_, i) => `${i + 5} 0 R`).join(" ")}]/Count ${pages}>>`,
    "<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>",
    `<</Length ${stream.length}>>\nstream\n${stream}\nendstream`,
    ...Array<string>(pages).fill(
      "<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]/Resources<</Font<</F1 3 0 R>>>>/Contents 4 0 R>>",
    ),
  ];
  let out = "%PDF-1.4\n";
  const offsets = objects.map((body, i) => {
    const at = out.length;
    out += `${i + 1} 0 obj\n${body}\nendobj\n`;
    return String(at).padStart(10, "0");
  });
  const xref = out.length;
  const size = objects.length + 1;
  out += `xref\n0 ${size}\n0000000000 65535 f \n${offsets.map((o) => `${o} 00000 n \n`).join("")}`;
  return Buffer.from(`${out}trailer\n<</Size ${size}/Root 1 0 R>>\nstartxref\n${xref}\n%%EOF`);
}

const result = (totalPages = 1) => ({
  totalPages,
  text: "# md",
  pages: [{ pageNum: 1, width: 612, height: 792, text: "plano", textItems: [{ text: "plano", x: 1, y: 2, width: 3, height: 4, words: [] }] }],
});
const fake = (parse: Parser["parse"]) => {
  const parser = { parse: vi.fn(parse) };
  g.liteparse = Promise.resolve(parser);
  return parser;
};

// Cierra el parser de CADA prueba (los reales tienen un proceso hijo) antes de olvidarlo.
afterEach(async () => {
  (await g.liteparse)?.close?.();
  g.liteparse = undefined;
  g.liteparseQueue = undefined;
});

describe("extractPdf (LiteParse real)", () => {
  it("los tres formatos de un PDF, sin OCR", async () => {
    const out = await extractPdf(tinyPdf("Hola mundo"), ["markdown", "text", "json"]);
    expect(out.extractionError).toBeUndefined();
    expect(out.extracted?.markdown).toContain("Hola mundo");
    expect(out.extracted?.text).toContain("Hola mundo");
    expect(JSON.parse(out.extracted!.json!).pages[0].textItems[0].text).toBe("Hola mundo");
  });

  it("un PDF roto da extractionError genérico y el siguiente funciona", async () => {
    expect(await extractPdf(Buffer.from("esto no es un PDF"), ["text"])).toEqual({
      extractionError: "No se pudo extraer el contenido del PDF",
    });
    expect((await extractPdf(tinyPdf("Otra"), ["text"])).extracted?.text).toContain("Otra");
  });

  it("tope de páginas: extrae las primeras 200 y avisa", async () => {
    const out = await extractPdf(tinyPdf("Hoja", 201), ["json"]);
    expect(out.extractionError).toBe("Solo se extrajo el contenido de las primeras 200 páginas");
    expect(JSON.parse(out.extracted!.json!).pages).toHaveLength(200);
  });

  it("ParseTimeoutError de la librería: se informa como tardanza", async () => {
    // Plazo de 1 ms contra 200 páginas (decenas de ms): vence siempre.
    g.liteparse = Promise.resolve(new LiteParse({ ocrEnabled: false, quiet: true, poolSize: 1, parseTimeoutMs: 1 }));
    expect(await extractPdf(tinyPdf("Hoja", 200), ["text"])).toEqual({
      extractionError: "La extracción del contenido tardó demasiado",
    });
  });
});

describe("extractPdf (parser falso)", () => {
  it("solo los formatos pedidos (repetidos no cuentan) y el JSON indentado", async () => {
    fake(async () => result());
    const out = await extractPdf(Buffer.from("x"), ["json", "json", "text"]);
    expect(Object.keys(out.extracted!).sort()).toEqual(["json", "text"]);
    expect(out.extracted!.text).toBe("plano");
    expect(out.extracted!.json).toContain('\n  "pages"');
    expect(out.extracted!.json).not.toContain("words");
  });

  it("avisa si el documento se recortó, conservando lo extraído", async () => {
    fake(async () => result(500));
    expect(await extractPdf(Buffer.from("x"), ["markdown"])).toEqual({
      extracted: { markdown: "# md" },
      extractionError: "Solo se extrajo el contenido de las primeras 1 páginas",
    });
  });

  it("de uno en uno: plazo vencido o cancelación en cola no llegan a parsear", async () => {
    let finish!: (r: unknown) => void;
    const parser = fake(() => new Promise((resolve) => (finish = resolve)));
    const first = extractPdf(Buffer.from("1"), ["text"], { timeoutMs: 30 });
    const slow = extractPdf(Buffer.from("2"), ["text"], { timeoutMs: 30 });
    const client = new AbortController();
    const cancelled = extractPdf(Buffer.from("3"), ["text"], { signal: client.signal });
    client.abort();
    await expect(cancelled).rejects.toMatchObject({ name: "AbortError" });
    const timeout = { extractionError: "La extracción del contenido tardó demasiado" };
    expect(await first).toEqual(timeout);
    expect(await slow).toEqual(timeout);

    const next = extractPdf(Buffer.from("4"), ["text"]);
    await new Promise((r) => setTimeout(r, 20));
    expect(parser.parse).toHaveBeenCalledTimes(1); // el abandonado sigue ocupando el turno
    finish(result());
    await vi.waitFor(() => expect(parser.parse).toHaveBeenCalledTimes(2));
    finish(result());
    expect(await next).toEqual({ extracted: { text: "plano" } });
  });
});

describe("POST /api/templates/{id}/pdf con formats (navegador falso)", () => {
  const post = (body: unknown, signal?: AbortSignal) =>
    new Request("http://test", { method: "POST", body: JSON.stringify(body), signal });
  const setup = async () => {
    const page = { setDefaultTimeout() {}, route: async () => {}, setContent: async () => {}, pdf: async () => Buffer.from("%PDF-") };
    g.browser = Promise.resolve({ newContext: async () => ({ newPage: async () => page, close: async () => {} }) });
    const created = await list.POST(post({ name: "Formatos", html: "<p>hola</p>", variables: [] }));
    const ctx = { params: Promise.resolve({ id: String((await created.json()).id) }) };
    return (body: unknown, signal?: AbortSignal) => pdf.POST(post(body, signal), ctx);
  };
  afterAll(() => void (g.browser = undefined));

  it("sin formats la respuesta no cambia; con formats añade extracted; 422 si no es válido", async () => {
    const call = await setup();
    const parser = fake(async () => result());
    for (const body of [{ data: {} }, { data: {}, formats: [] }]) {
      expect(Object.keys(await (await call(body)).json()).sort()).toEqual(["filename", "pdfBase64"]);
    }
    expect(parser.parse).not.toHaveBeenCalled();
    expect((await (await call({ data: {}, formats: ["markdown"] })).json()).extracted).toEqual({ markdown: "# md" });
    expect((await call({ data: {}, formats: ["xml"] })).status).toBe(422);
    expect((await call({ data: {}, formats: ["text", "text", "text", "text"] })).status).toBe(422);
  });

  it("si la extracción falla: 200 con el PDF y sin detalles internos", async () => {
    const call = await setup();
    fake(async () => {
      throw new Error("detalle interno");
    });
    const res = await call({ data: {}, formats: ["markdown"] });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      filename: "Formatos.pdf",
      pdfBase64: Buffer.from("%PDF-").toString("base64"),
      extractionError: "No se pudo extraer el contenido del PDF",
    });
  });

  it("el cliente aborta durante la extracción: 499", async () => {
    const call = await setup();
    const client = new AbortController();
    const parser = fake(() => new Promise(() => {}));
    const res = call({ data: {}, formats: ["text"] }, client.signal);
    await vi.waitFor(() => expect(parser.parse).toHaveBeenCalled());
    client.abort();
    expect((await res).status).toBe(499);
  });
});
