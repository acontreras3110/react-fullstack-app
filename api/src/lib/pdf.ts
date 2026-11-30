import { chromium, type Browser, type BrowserContext } from "playwright";
import { HttpError } from "./http";

/**
 * HTML -> PDF con Chromium (Playwright).
 *
 * - UN navegador reutilizado (arrancarlo cuesta ~1 s); un CONTEXTO nuevo por petición
 *   (aislado: sin cookies/estado compartido) que se cierra siempre (finally).
 * - Sin JavaScript (`javaScriptEnabled: false`) y sin red (toda petición se aborta):
 *   aunque algo se colara en el HTML, no puede ejecutar ni llamar a nada.
 * - Timeout por petición y máximo de PDFs simultáneos (cada página consume memoria).
 * - Cancelable con un AbortSignal (el cliente cortó): en cola no llega a empezar; generando,
 *   se abandona y se cierra el contexto. En ambos casos la promesa rechaza con `signal.reason`.
 */
const g = globalThis as unknown as { browser?: Promise<Browser> };

function getBrowser(): Promise<Browser> {
  if (!g.browser) {
    // Guardamos la PROMESA (no el Browser): si llegan 5 peticiones a la vez mientras
    // arranca, todas esperan al mismo arranque en vez de lanzar 5 navegadores.
    g.browser = chromium.launch({ args: ["--disable-dev-shm-usage"] });
    g.browser.then(
      (b) => b.on("disconnected", () => (g.browser = undefined)), // se cayó -> relanzar la próxima vez
      () => (g.browser = undefined), // no arrancó -> reintentar la próxima vez
    );
  }
  return g.browser;
}

// Semáforo mínimo: como mucho MAX_CONCURRENT PDFs a la vez; el resto espera en cola.
const MAX_CONCURRENT = 3;
let running = 0; // cupos ocupados
const queue: (() => void)[] = [];

/** Espera en cola a que le TRASPASEN un cupo; si se aborta antes, sale de la cola. */
function waitTurn(signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const turn = () => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    };
    // Solo puede saltar mientras `turn` sigue en la cola (`turn` retira este listener).
    const onAbort = () => {
      queue.splice(queue.indexOf(turn), 1);
      reject(signal!.reason);
    };
    queue.push(turn);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

async function withSlot<T>(fn: () => Promise<T>, signal?: AbortSignal): Promise<T> {
  signal?.throwIfAborted();
  if (running >= MAX_CONCURRENT) await waitTurn(signal);
  else running++;
  try {
    signal?.throwIfAborted(); // abortado justo después de recibir el turno
    return await fn();
  } finally {
    // El cupo pasa DIRECTO al siguiente (running no baja): así una petición recién llegada
    // no puede colarse entre que se libera y el que esperaba se reanuda.
    const next = queue.shift();
    if (next) next();
    else running--;
  }
}

async function printPage(context: BrowserContext, html: string, timeoutMs: number): Promise<Buffer> {
  const page = await context.newPage();
  page.setDefaultTimeout(timeoutMs);
  await page.route("**/*", (route) => route.abort("blockedbyclient")); // sin red
  await page.setContent(html, { waitUntil: "load" });
  return page.pdf({ format: "Letter", printBackground: true, preferCSSPageSize: true });
}

export function htmlToPdf(
  html: string,
  { signal, timeoutMs = 20_000 }: { signal?: AbortSignal; timeoutMs?: number } = {},
): Promise<Buffer> {
  return withSlot(async () => {
    const browser = await getBrowser();
    signal?.throwIfAborted();
    const context = await browser.newContext({ javaScriptEnabled: false });
    // No basta con cerrar el contexto al abortar y esperar el error: si se cierra mientras
    // `newPage()` está en curso, esa promesa NO termina nunca (y el cupo se perdería).
    // Por eso se compite contra la señal; el `finally` cierra el contexto y corta el trabajo.
    let onAbort = () => {};
    const aborted = new Promise<never>((_, reject) => {
      onAbort = () => reject(signal!.reason);
      signal?.addEventListener("abort", onAbort, { once: true });
    });
    try {
      signal?.throwIfAborted(); // abortado durante newContext: el listener ya no saltaría
      // `race` se suscribe a las dos: la que pierda no queda como rechazo sin manejar.
      return await Promise.race([printPage(context, html, timeoutMs), aborted]);
    } catch (e) {
      signal?.throwIfAborted(); // si falló estando abortado, es cancelación y no error
      if (e instanceof Error && e.name === "TimeoutError") throw new HttpError(504, "El PDF tardó demasiado");
      throw e;
    } finally {
      signal?.removeEventListener("abort", onAbort);
      await context.close();
    }
  }, signal);
}
