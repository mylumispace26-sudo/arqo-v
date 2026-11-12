import assert from "node:assert/strict";
import test from "node:test";
import { parseEnv, getEnvValue } from "./load-env.mjs";

// قيم وهمية فقط؛ لا يُستخدم أي مفتاح حقيقي في الاختبار.
test("reads values from CRLF files with a BOM and blank lines", () => {
  const text = "﻿FAKE_URL=https://example.test\r\n\r\nFAKE_KEY=fake-value-123\r\n";
  const values = parseEnv(text);
  assert.equal(getEnvValue(values, "FAKE_URL"), "https://example.test");
  assert.equal(getEnvValue(values, "FAKE_KEY"), "fake-value-123");
});

test("handles comments, export prefix, and quoted values", () => {
  const text = "# comment\nexport FAKE_A=plain\nFAKE_B=\"quoted value\"\nFAKE_C='single'\n";
  const values = parseEnv(text);
  assert.equal(values.FAKE_A, "plain");
  assert.equal(values.FAKE_B, "quoted value");
  assert.equal(values.FAKE_C, "single");
});

test("empty and missing variables come back as empty strings", () => {
  const values = parseEnv("FAKE_EMPTY=\n");
  assert.equal(getEnvValue(values, "FAKE_EMPTY"), "");
  assert.equal(getEnvValue(values, "FAKE_MISSING"), "");
});
