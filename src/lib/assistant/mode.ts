// مصدر الإجابة كما يعيده الخادم لكل رسالة. الشارة تعتمد على هذه القيمة وحدها، لا على وجود المفتاح.
export type AssistantMode = "ai" | "rules" | "rules_fallback";

export function assistantModeBadge(mode: AssistantMode | undefined, english: boolean) {
  if (mode === "ai") {
    return { label: "Claude AI", tone: "ai" as const, title: english ? "Answered by Claude" : "أجاب عنها Claude" };
  }
  if (mode === "rules" || mode === "rules_fallback") {
    const title =
      mode === "rules_fallback"
        ? english ? "Claude was unavailable, so the traditional assistant answered" : "تعذر الوصول إلى Claude، فأجاب المساعد التقليدي"
        : english ? "Answered by the traditional assistant" : "أجاب عنها المساعد التقليدي";
    return { label: english ? "Traditional assistant" : "المساعد التقليدي", tone: "rules" as const, title };
  }
  // رسائل قديمة محفوظة لا تحمل مصدرًا؛ لا نخمّن.
  return null;
}
