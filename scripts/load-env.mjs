// يقرأ ملف .env.local بطريقة موثوقة: UTF-8 مع أو دون BOM، وأسطر CRLF أو LF، وتعليقات، وقيم بين علامات تنصيص.
// لا يطبع أي قيمة. استخدم getEnvValue فقط داخل الكود.
import { readFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export function parseEnv(text) {
  const values = {};
  const clean = text.replace(/^﻿/, "");
  for (const rawLine of clean.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const match = line.match(/^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (!match) continue;
    let value = match[2].trim();
    const quote = value[0];
    if ((quote === '"' || quote === "'") && value.endsWith(quote) && value.length >= 2) {
      value = value.slice(1, -1);
    }
    values[match[1]] = value;
  }
  return values;
}

// مسار الملف يُحسب من موقع هذا الملف، فيعمل السكربت من أي مجلد.
export function projectRoot() {
  return join(dirname(fileURLToPath(import.meta.url)), "..");
}

export function loadEnvFile(path = join(projectRoot(), ".env.local")) {
  if (!existsSync(path)) return {};
  return parseEnv(readFileSync(path, "utf8"));
}

export function getEnvValue(values, name) {
  return (values[name] ?? "").trim();
}
