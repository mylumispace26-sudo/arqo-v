// حالات عروض الأسعار. يجب أن تطابق قيود قاعدة البيانات في 202611040002_quote_three_statuses.sql.
// مسار الحالة: قيد الإعداد ← تم الإرسال ← تم الاعتماد.

export const quoteStatuses = ["draft", "sent", "approved"] as const;

export type QuoteStatus = (typeof quoteStatuses)[number];

export const quoteStatusLabels: Record<QuoteStatus, string> = {
  draft: "قيد الإعداد",
  sent: "تم الإرسال",
  approved: "تم الاعتماد",
};

export const quoteStatusLabelsEn: Record<QuoteStatus, string> = {
  draft: "In preparation",
  sent: "Sent",
  approved: "Approved",
};

export const quoteStatusTransitions: Record<QuoteStatus, QuoteStatus[]> = {
  draft: ["sent"],
  sent: ["approved", "draft"],
  approved: [],
};

export function isQuoteStatus(value: unknown): value is QuoteStatus {
  return typeof value === "string" && (quoteStatuses as readonly string[]).includes(value);
}

export function canTransitionQuoteStatus(from: QuoteStatus, to: QuoteStatus) {
  return quoteStatusTransitions[from].includes(to);
}