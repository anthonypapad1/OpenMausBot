import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { CorsoMark } from "./CorsoMark";

describe("Corso's mark", () => {
  it("is a white peak on the indigo rounded square, at the size asked", () => {
    const html = renderToStaticMarkup(createElement(CorsoMark, { size: 72 }));
    for (const part of ['width="72"', 'height="72"', 'rx="6.5"', 'fill="#3B4FD2"', 'fill="white"']) expect(html).toContain(part);
  });

  it("is decoration: the words beside it say the name", () => {
    expect(renderToStaticMarkup(createElement(CorsoMark, { size: 24 }))).toContain('aria-hidden="true"');
  });
});
