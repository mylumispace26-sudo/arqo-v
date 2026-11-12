// اختبار اتصال حقيقي بـ Claude API. يقرأ .env.local من جذر المشروع (من أي مجلد يُشغَّل) ولا يطبع المفتاح.
// التشغيل: node scripts/check-claude.mjs
import { loadEnvFile, getEnvValue } from "./load-env.mjs";

const env = loadEnvFile();
const apiKey = getEnvValue(env, "ANTHROPIC_API_KEY");
const model = getEnvValue(env, "ANTHROPIC_MODEL") || "claude-haiku-5-5";

if (!apiKey) {
  console.log("FAIL: ANTHROPIC_API_KEY غير موجود في .env.local. أضفه ثم أعد التشغيل.");
  process.exit(1);
}

try {
  const response = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model,
      max_tokens: 20,
      messages: [{ role: "user", content: "ردّ بكلمة واحدة: تم" }],
    }),
    signal: AbortSignal.timeout(20000),
  });
  if (response.status === 401) {
    console.log("FAIL: المفتاح غير صالح (401).");
    process.exit(1);
  }
  if (!response.ok) {
    console.log(`FAIL: Claude أعاد الحالة ${response.status}. تحقق من اسم النموذج ${model} وحدود الحساب.`);
    process.exit(1);
  }
  const body = await response.json();
  const text = (body.content ?? []).filter((block) => block.type === "text").map((block) => block.text).join(" ");
  console.log(`OK: الاتصال يعمل مع النموذج ${model}. الرد: "${text.trim()}"`);
} catch (error) {
  console.log(`FAIL: تعذر الوصول إلى Claude (${error?.name ?? "خطأ شبكة"}).`);
  process.exit(1);
}
