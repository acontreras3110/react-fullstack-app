import { afterAll, describe, expect, it, vi } from "vitest";
import * as list from "@/app/api/templates/route";
import * as pdf from "@/app/api/templates/[id]/pdf/route";
import * as preview from "@/app/api/templates/[id]/render/route";
import { htmlToPdf } from "@/lib/pdf";
import { renderTemplate } from "@/lib/render";

const vars = (...keys: string[]) => keys.map((key) => ({ key, label: key.toUpperCase(), required: true }));

describe("renderTemplate", () => {
  it("escapa los valores: un <script> del usuario sale como texto", () => {
    const html = renderTemplate({ html: "<p>{{nombre}}</p>", variables: vars("nombre") }, { nombre: `<script>alert(1)</script>"` });
    expect(html).toBe("<p>&lt;script&gt;alert(1)&lt;/script&gt;&quot;</p>");
  });

  it("{{{x}}} (sin escapar) se vuelve a sanear: no quedan script ni on*", () => {
    const html = renderTemplate(
      { html: "<div>{{{x}}}</div>", variables: vars("x") },
      { x: `<b onclick="x()">hola</b><script>alert(1)</script>` },
    );
    expect(html).toBe("<div><b>hola</b></div>");
  });

  it("ifEquals compara como texto, each recorre filas, ignora claves desconocidas", () => {
    const tpl = {
      html: `{{#ifEquals medio-pago 1}}PAT{{else}}OTRO{{/ifEquals}}|{{#each items}}[{{this.codigo}}]{{/each}}|{{extra}}`,
      variables: [...vars("medio-pago", "items"), { key: "extra", label: "Extra", required: false }],
    };
    expect(renderTemplate(tpl, { "medio-pago": "1", items: [{ codigo: "A" }, { codigo: "B" }], otra: "x" })).toBe("PAT|[A][B]|");
    expect(renderTemplate(tpl, { "medio-pago": "2", items: [{ codigo: "A" }] })).toBe("OTRO|[A]|");
  });

  it("422 si falta un obligatorio (vacío, espacios o lista vacía)", () => {
    const tpl = { html: "{{a}}{{#each l}}x{{/each}}", variables: vars("a", "l") };
    expect(() => renderTemplate(tpl, { a: "  ", l: [{}] })).toThrow(/Faltan datos obligatorios: A/);
    expect(() => renderTemplate(tpl, { a: "x", l: [] })).toThrow(/L/);
  });
});

const g = globalThis as unknown as { browser?: Promise<unknown> };
const post = (body: unknown, signal?: AbortSignal) =>
  new Request("http://test", { method: "POST", body: JSON.stringify(body), signal });
const ctx = (id: number | string) => ({ params: Promise.resolve({ id: String(id) }) });
const createTemplate = async (html: string, ...keys: string[]): Promise<number> =>
  (await (await list.POST(post({ name: "Vista previa", html, variables: vars(...keys) }))).json()).id;

describe("POST /api/templates/{id}/render", () => {
  it("no exige obligatorios (salen vacíos), escapa, ignora claves desconocidas y no arranca Chromium", async () => {
    const id = await createTemplate("<p>{{a}}|{{b}}|{{#each l}}x{{/each}}</p>", "a", "b", "l");
    const call = (data: unknown) => preview.POST(post({ data }), ctx(id));

    const empty = await call({});
    expect(empty.status).toBe(200);
    expect(await empty.json()).toEqual({ html: "<p>||</p>" });
    expect(await (await call({ a: "<script>x</script>", otra: "y" })).json()).toEqual({
      html: "<p>&lt;script&gt;x&lt;/script&gt;||</p>",
    });
    expect(g.browser).toBeUndefined();
  });

  it("404 si no existe; 422 si el cuerpo o la plantilla son inválidos", async () => {
    expect((await preview.POST(post({ data: {} }), ctx(9999))).status).toBe(404);
    const id = await createTemplate("{{#desconocido a}}x{{/desconocido}}", "a");
    expect((await preview.POST(post({ data: { a: 1 } }), ctx(id))).status).toBe(422);
    expect((await preview.POST(post({ data: { a: "1" } }), ctx(id))).status).toBe(422);
  });
});

// Navegador FALSO: page.pdf() no termina hasta que el test lo decide (o se cierra el contexto),
// así se controla el semáforo sin depender de tiempos.
function fakeBrowser() {
  const jobs: { finish: () => void; closed: boolean }[] = [];
  const newContext = async () => {
    let finish!: () => void;
    let fail!: (e: Error) => void;
    const done = new Promise<Buffer>((resolve, reject) => {
      finish = () => resolve(Buffer.from("%PDF-"));
      fail = reject;
    });
    done.catch(() => {});
    const job = { finish, closed: false };
    jobs.push(job);
    return {
      newPage: async () => ({ setDefaultTimeout() {}, route: async () => {}, setContent: async () => {}, pdf: () => done }),
      close: async () => {
        job.closed = true;
        fail(new Error("Target closed"));
      },
    };
  };
  return { jobs, browser: { newContext } };
}
const settle = () => new Promise((r) => setTimeout(r, 20));
const expectStarted = async (jobs: unknown[], n: number) => {
  await settle(); // da tiempo a que se cuele alguno de más
  expect(jobs).toHaveLength(n);
};

describe("htmlToPdf: cancelación y semáforo (navegador falso)", () => {
  afterAll(() => void (g.browser = undefined));

  it("señal ya abortada: no abre contexto", async () => {
    const { jobs, browser } = fakeBrowser();
    g.browser = Promise.resolve(browser);
    await expect(htmlToPdf("x", { signal: AbortSignal.abort() })).rejects.toMatchObject({ name: "AbortError" });
    expect(jobs).toHaveLength(0);
  });

  it("abortar en cola o a mitad no pierde ni duplica cupos", async () => {
    const { jobs, browser } = fakeBrowser();
    g.browser = Promise.resolve(browser);
    const running = new AbortController();
    const queued = new AbortController();
    const first = htmlToPdf("1", { signal: running.signal });
    const second = htmlToPdf("2");
    const third = htmlToPdf("3");
    await expectStarted(jobs, 3);

    const cancelled = htmlToPdf("en cola", { signal: queued.signal });
    const waiting = [htmlToPdf("5"), htmlToPdf("6")];
    queued.abort();
    await expect(cancelled).rejects.toMatchObject({ name: "AbortError" });
    await expectStarted(jobs, 3); // salir de la cola no deja pasar a nadie

    running.abort(); // a mitad: se cierra su contexto y su cupo pasa al siguiente
    await expect(first).rejects.toMatchObject({ name: "AbortError" });
    expect(jobs[0]!.closed).toBe(true);
    await expectStarted(jobs, 4);

    jobs[1]!.finish();
    await expectStarted(jobs, 5);
    jobs.slice(2).forEach((j) => j.finish());
    await Promise.all([second, third, ...waiting]);

    // Con todo libre siguen entrando exactamente 3.
    const again = [1, 2, 3, 4].map(() => htmlToPdf("y"));
    await expectStarted(jobs, 8);
    jobs[5]!.finish();
    await expectStarted(jobs, 9);
    jobs.slice(6).forEach((j) => j.finish());
    await Promise.all(again);
  });
});

describe("POST /api/templates/{id}/pdf (Playwright real)", () => {
  afterAll(async () => {
    await ((await g.browser) as { close(): Promise<void> } | undefined)?.close();
  });

  it("abortar a mitad interrumpe Chromium, cierra el contexto y el siguiente PDF sale", async () => {
    await htmlToPdf("<p>calentar</p>");
    const browser = (await g.browser) as import("playwright").Browser;
    const big = "<div style='page-break-after:always'>página</div>".repeat(3000);
    // Abortos en distintas fases (0 ms = durante newPage; más tarde = setContent / pdf) y más
    // abortos que cupos: si se perdiera alguno, el PDF final se quedaría en cola.
    for (const delay of [0, 0, 20, 100, 400]) {
      const ac = new AbortController();
      const job = htmlToPdf(big, { signal: ac.signal });
      await vi.waitFor(() => expect(browser.contexts()).toHaveLength(1), { interval: 1 });
      await new Promise((r) => setTimeout(r, delay));
      ac.abort();
      await expect(job).rejects.toMatchObject({ name: "AbortError" });
      expect(browser.contexts()).toHaveLength(0);
    }
    expect((await htmlToPdf("<p>ok</p>")).subarray(0, 5).toString()).toBe("%PDF-");
  }, 60_000);

  it("petición abortada: 499, ni 500 ni 504", async () => {
    const id = await createTemplate("<p>{{a}}</p>", "a");
    const ac = new AbortController();
    const req = post({ data: { a: "1" } }, ac.signal);
    ac.abort(); // el cuerpo aún se puede leer: la cancelación llega hasta htmlToPdf
    expect((await pdf.POST(req, ctx(id))).status).toBe(499);
  });

  it("devuelve un PDF en Base64; 422 sin datos obligatorios; 404 si no existe", async () => {
    const created = await list.POST(
      new Request("http://test", {
        method: "POST",
        body: JSON.stringify({ name: "Carta de prueba", html: "<h1>Hola {{nombre}}</h1>", variables: vars("nombre") }),
      }),
    );
    const { id } = await created.json();
    const call = (data: unknown, tid = id) =>
      pdf.POST(new Request("http://test", { method: "POST", body: JSON.stringify({ data }) }), {
        params: Promise.resolve({ id: String(tid) }),
      });

    const ok = await call({ nombre: "Ana" });
    expect(ok.status).toBe(200);
    const out = await ok.json();
    expect(out.filename).toBe("Carta_de_prueba.pdf");
    expect(Buffer.from(out.pdfBase64, "base64").subarray(0, 5).toString()).toBe("%PDF-");

    expect((await call({})).status).toBe(422);
    expect((await call({ nombre: "x" }, 9999)).status).toBe(404);
  }, 60_000);
});
