import { chromium, type Browser, type Page } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sanitizeTemplateHtml, sanitizeWithStats } from "@/lib/template";

let browser: Browser;
let page: Page;
beforeAll(async () => {
  browser = await chromium.launch();
  page = await browser.newPage();
});
afterAll(() => browser.close());

/** Lo que nunca puede quedar en la salida, según el parser del navegador (DOMParser no ejecuta nada). */
const dangers = (html: string) =>
  page.evaluate((source) => {
    const forbidden = ["script", "iframe", "frame", "frameset", "object", "embed", "applet", "base", "link", "noscript"];
    const doc = new DOMParser().parseFromString(source, "text/html");
    const found: string[] = [];
    for (const el of Array.from(doc.querySelectorAll("*"))) {
      const tag = el.localName;
      if (forbidden.includes(tag)) found.push(tag);
      if (tag === "meta" && el.hasAttribute("http-equiv")) found.push("meta http-equiv");
      for (const { name, value } of Array.from(el.attributes)) {
        if (name.startsWith("on") || name === "srcdoc" || /^\s*javascript:/i.test(value)) found.push(name);
      }
    }
    return found;
  }, html);

describe("saneado: no pierde contenido legítimo", () => {
  it.each([
    ['<p>Antes</p><frame src="x"><p>Resto</p>', "<p>Antes</p><p>Resto</p>"],
    ['<div><object data="x"></div><p>Resto</p>', "<div></div><p>Resto</p>"],
    ['<div><object><object></div><p>Resto</p>', "<div></div><p>Resto</p>"],
    ["<div><object><applet><b>x</div><p>Resto</p>", "<div></div><p>Resto</p>"],
    ['<svg><object/></svg><p>Resto</p>', "<svg></svg><p>Resto</p>"],
    ["<svg><script></svg><p>Resto</p>", "<svg></svg><p>Resto</p>"],
    ["<p>a</p ><script>x</script><p>Resto</p>", "<p>a</p ><p>Resto</p>"],
  ])("%s", (input, expected) => {
    expect(sanitizeTemplateHtml(input)).toBe(expected);
  });
});

describe("saneado: sin cerrar se corta hasta el final", () => {
  it.each([
    ["<p>a</p><script>alert(1)</div><p>x</p>", "<p>a</p>"],
    ['<p>a</p><object data="x"><p onclick="y()">x</p>', "<p>a</p>"],
    ["<p>a</p><div><iframe></div><p>x</p>", "<p>a</p><div>"],
    ["<p>a</p><object><object></object><p>x</p>", "<p>a</p>"],
  ])("%s", (input, expected) => {
    expect(sanitizeTemplateHtml(input)).toBe(expected);
  });
});

describe("saneado: la salida nunca queda peligrosa", () => {
  it.each([
    '<div><object></div><p onclick="x()">a</p><a href="javascript:x()">b</a>',
    "<div><object></div><script>x()</script><meta http-equiv=refresh content=0>",
    '<frame src="x"><iframe srcdoc="y"></iframe><img src=x onerror=y>',
    "<div><object><p></div><embed src=x><div srcdoc=y></div>",
    // Basura en la etiqueta de cierre.
    "<script></script <img src=x onerror=alert(1)>",
    `</p a="><x y='"><img src=x onerror=alert(1)>'>`,
    "<p></p ><img src=x onerror=alert(1)>",
    // Al cortar, los trozos se juntan en una etiqueta nueva.
    "<<link>script>alert(1)</script>",
    "<div><<object></div>img src=x onerror=alert(1)>",
    "<<<link>link>script>alert(1)</script>",
    // CDATA: en HTML el navegador lo cierra en el primer ">".
    "<![CDATA[><script>alert(1)</script>",
    "<![CD<![CDATA[ATA[><img src=x onerror=alert(1)>",
    // <form> anidado: htmlparser2 lo ignora, el navegador en <svg> no.
    '<form><svg><form onload="alert(1)">',
    '<form><svg><form onload="alert(1)" />',
  ])("%s", async (input) => {
    expect(await dangers(sanitizeTemplateHtml(input))).toEqual([]);
  });

  it("sigue contando lo quitado", () => {
    expect(sanitizeWithStats('<frame><div><object></div><p onclick="x">a</p>')).toMatchObject({
      elements: 2,
      tags: ["frame", "object"],
      attributes: 1,
    });
  });

  it("422 si hay demasiadas etiquetas escondidas unas en otras", () => {
    const input = "<".repeat(20) + "<link>" + "link>".repeat(20);
    expect(() => sanitizeTemplateHtml(input)).toThrow(/no se puede sanear/);
  });
});
