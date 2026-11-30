import { sql } from "drizzle-orm";
import { db } from "@/db";
import { log } from "./logger";

/** `select 1` con timeout corto. Registra el fallo; el éxito lo registra quien llama. */
export async function checkDb(timeoutMs: number): Promise<boolean> {
  const start = Date.now();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      db.execute(sql`select 1`),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(Object.assign(new Error(), { name: "TimeoutError" })), timeoutMs);
      }),
    ]);
    return true;
  } catch (err) {
    log.error("db.check", "BD no disponible", { ms: Date.now() - start, err });
    return false;
  } finally {
    clearTimeout(timer);
  }
}
