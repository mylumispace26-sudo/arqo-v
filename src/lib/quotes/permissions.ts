// صلاحيات عروض الأسعار على الواجهة. تستخدم مفاتيح الكتالوج نفسها التي تفحصها قاعدة البيانات
// (quotes.*)، والحماية الفعلية في الخادم وقاعدة البيانات؛ الواجهة تعرض الخيارات المسموحة فقط.
import type { QuoteStatus } from "./status";

export type QuoteActor = {
  role?: string | null;
  permissions?: readonly string[] | null;
};

// المالك يملك كل الصلاحيات في قاعدة البيانات (has_permission)، فتطابقه الواجهة.
function can(actor: QuoteActor | null | undefined, key: string) {
  if (!actor) return false;
  if (actor.role === "owner") return true;
  return (actor.permissions ?? []).includes(key);
}

export function canCreateQuote(actor: QuoteActor | null | undefined) {
  return can(actor, "quotes.create");
}

export function canEditQuote(actor: QuoteActor | null | undefined) {
  return can(actor, "quotes.edit");
}

// الانتقالات: أي تغيير يتطلب quotes.edit، والانتقال من/إلى "معتمد" يتطلب quotes.approve أيضًا.
export function allowedQuoteTransitions(actor: QuoteActor | null | undefined, from: QuoteStatus): QuoteStatus[] {
  if (!can(actor, "quotes.edit")) return [];
  const canApprove = can(actor, "quotes.approve");
  const targets: QuoteStatus[] = ["draft", "sent", "approved"];
  return targets.filter(
    (to) => to !== from && (canApprove || (to !== "approved" && from !== "approved")),
  );
}

// الحذف النهائي للمسودات فقط.
export function canDeleteQuote(actor: QuoteActor | null | undefined, status: QuoteStatus) {
  return can(actor, "quotes.delete") && status === "draft";
}

// الأرشفة تتطلب quotes.delete لأنها بديل الحذف.
export function canArchiveQuote(actor: QuoteActor | null | undefined) {
  return can(actor, "quotes.delete");
}

// إلغاء الأرشفة يتطلب quotes.edit (مطابق لـ unarchive_quote في قاعدة البيانات).
export function canUnarchiveQuote(actor: QuoteActor | null | undefined) {
  return can(actor, "quotes.edit");
}
