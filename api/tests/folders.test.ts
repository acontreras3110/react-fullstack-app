import { describe, expect, it } from "vitest";
import { Folder } from "../src/lib/schemas";

describe("sección de la plantilla", () => {
  it("normaliza los niveles", () => {
    expect(Folder.parse(" poliza >  renovacion > cliente   1 ")).toBe("poliza/renovacion/cliente 1");
    expect(Folder.parse("contratos//vida/")).toBe("contratos/vida");
  });

  it("es opcional", () => {
    expect(Folder.parse(undefined)).toBe("");
  });
});
