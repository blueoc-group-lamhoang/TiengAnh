import test from "node:test";
import assert from "node:assert/strict";
import { escapeHtml, formatDateTime } from "../public/ui.js";

test("escapeHtml escapes markup and quotes", () => {
  assert.equal(escapeHtml(`<img src=x onerror="a('b')">&`),
    "&lt;img src=x onerror=&quot;a(&#39;b&#39;)&quot;&gt;&amp;");
});

test("escapeHtml tolerates null, undefined and numbers", () => {
  assert.equal(escapeHtml(null), "");
  assert.equal(escapeHtml(undefined), "");
  assert.equal(escapeHtml(7), "7");
});

test("formatDateTime shows Vietnam time and a dash for bad input", () => {
  assert.match(formatDateTime("2026-01-01T17:30:00Z"), /Jan 2, 2026/); // 00:30 next day in UTC+7
  assert.equal(formatDateTime(null), "—");
  assert.equal(formatDateTime("not a date"), "—");
});
