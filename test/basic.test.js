import test from "node:test";
import assert from "node:assert/strict";

import { createRenderer, createTranslator, renderTemplate } from "../src/index.js";

test("renderTemplate renders includes and loops", () => {
  const templates = {
    "base.j2": `<ul>{% for item in items %}{% include "item.j2" %}{% endfor %}</ul>`,
    "item.j2": `<li>{{ item }}</li>`
  };

  const output = renderTemplate("base.j2", { items: ["a", "b"] }, templates);
  assert.equal(output, "<ul><li>a</li><li>b</li></ul>");
});

test("createRenderer applies globals", () => {
  const renderer = createRenderer({
    globals: { title: "Hello" },
    templates: { "page.j2": `<h1>{{ title }}</h1>` }
  });

  assert.equal(renderer.render("page.j2"), "<h1>Hello</h1>");
});

test("createTranslator resolves dotted labels with fallback", () => {
  const t = createTranslator(
    { home: { title: "Trang chu" } },
    { home: { title: "Home", cta: "Contact" } }
  );

  assert.equal(t("home.title"), "Trang chu");
  assert.equal(t("home.cta"), "Contact");
  assert.equal(t("home.missing", "Fallback"), "Fallback");
});

test("if branch does not fall through to else when selected branch renders empty", () => {
  const templates = {
    "empty-true.j2": `{% if flag %}{% else %}<p>ELSE</p>{% endif %}`,
    "empty-false.j2": `{% if flag %}<p>TRUE</p>{% else %}{% endif %}`
  };

  assert.equal(renderTemplate("empty-true.j2", { flag: true }, templates), "");
  assert.equal(renderTemplate("empty-false.j2", { flag: false }, templates), "");
});
