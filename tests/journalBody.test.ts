import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { JournalBody } from "../src/client/components/JournalBody";

describe("JournalBody", () => {
  it("escapes HTML instead of rendering it", () => {
    const html = renderToStaticMarkup(
      createElement(JournalBody, {
        content: '<img src=x onerror="alert(document.cookie)">',
      })
    );
    expect(html).not.toContain("<img");
    expect(html).toContain("&lt;img");
  });

  it("keeps the supported markdown formatting", () => {
    const html = renderToStaticMarkup(
      createElement(JournalBody, { content: "**Bold** and *italic*" })
    );
    expect(html).toContain("<strong>Bold</strong>");
    expect(html).toContain("<em>italic</em>");
  });
});
