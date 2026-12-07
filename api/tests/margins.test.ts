import { describe, expect, it } from "vitest";
import { marginCss, splitHeaderFooter } from "../src/lib/headerFooter";

describe("márgenes elegidos en el editor", () => {
  const html = '<head><style data-pdf-margins data-top="3" data-bottom="0">@page{}</style></head><body></body>';

  it("los lee en px", () => {
    expect(splitHeaderFooter(html).margins).toEqual({ top: 113, bottom: 0 });
  });

  it("los respeta salvo que el encabezado o el pie necesiten más", () => {
    expect(marginCss(60, 40, { top: 113, bottom: 0 })).toContain("margin-top: 113px !important; margin-bottom: 40px");
    expect(marginCss(60, 0)).toContain("margin-top: 60px !important; margin-bottom: 48px");
  });
});
