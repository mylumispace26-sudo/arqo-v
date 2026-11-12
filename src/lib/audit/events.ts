// أحداث سجل التدقيق التي يُسمح للواجهة بتسجيلها عبر record_audit_event.
// مطابقة لقائمة allowed_actions في 202611050005_security_hardening.sql (يتحقق منها events.test.mjs).
// أي حدث إداري (فريق، شركة، صلاحيات، دعوات) يُكتب فقط من الوظائف الإدارية في قاعدة البيانات.
export const clientAuditActions = [
  "expense.created",
  "expense.updated",
  "expense.approved",
  "expense.archived",
  "expense.payment_recorded",
  "expense.attachment_added",
  "expense.linked_invoice",
] as const;

export type ClientAuditAction = (typeof clientAuditActions)[number];
