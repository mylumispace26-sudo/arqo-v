"use client";

import { useActionState, useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  archiveQuote,
  changeQuoteStatus,
  deleteQuote,
  duplicateQuoteDraft,
  unarchiveQuote,
  type FormState,
} from "@/app/actions";
import { quoteStatusLabels, isQuoteStatus, type QuoteStatus } from "@/lib/quotes/status";
import {
  allowedQuoteTransitions,
  canArchiveQuote,
  canDeleteQuote,
  canUnarchiveQuote,
  type QuoteActor,
} from "@/lib/quotes/permissions";

const initialState: FormState = {};

export function QuoteRowActions({
  quoteId,
  status,
  actor,
  archived = false,
  compact = false,
}: {
  quoteId: string;
  status: string;
  actor: QuoteActor;
  archived?: boolean;
  expiryDate?: string | null;
  compact?: boolean;
}) {
  const router = useRouter();
  const [copyState, copyAction, copyPending] = useActionState(duplicateQuoteDraft, initialState);
  const [statusState, statusAction, statusPending] = useActionState(changeQuoteStatus, initialState);
  const [deleteState, deleteAction, deletePending] = useActionState(deleteQuote, initialState);
  const [archiveState, archiveAction, archivePending] = useActionState(archiveQuote, initialState);
  const [restoreState, restoreAction, restorePending] = useActionState(unarchiveQuote, initialState);

  useEffect(() => {
    if (copyState.quoteId) router.push(`/quotes/${copyState.quoteId}/edit`);
  }, [copyState.quoteId, router]);

  useEffect(() => {
    if (statusState.success || deleteState.success || archiveState.success || restoreState.success) router.refresh();
  }, [statusState.success, deleteState.success, archiveState.success, restoreState.success, router]);

  const currentStatus = isQuoteStatus(status) ? status : null;
  const transitions: QuoteStatus[] = currentStatus && !archived ? allowedQuoteTransitions(actor, currentStatus) : [];
  const error = copyState.error || statusState.error || deleteState.error || archiveState.error || restoreState.error;

  return (
    <div className="quote-row-actions">
      {!compact && (
        <Link aria-label="عرض عرض السعر" className="quote-action-icon" href={`/quotes/${quoteId}`} title="عرض">
          ↗
        </Link>
      )}
      {!compact && status === "draft" && !archived && (
        <Link aria-label="تعديل المسودة" className="quote-action-icon" href={`/quotes/${quoteId}/edit`} title="تعديل">
          ✎
        </Link>
      )}
      {!compact && (
        <form action={copyAction}>
          <input name="quote_id" type="hidden" value={quoteId} />
          <button aria-label="نسخ العرض" className="quote-action-icon" disabled={copyPending} title="نسخ" type="submit">
            ⧉
          </button>
        </form>
      )}
      {transitions.length > 0 && (
        <details className="quote-status-menu">
          <summary aria-label="تغيير حالة العرض">الحالة</summary>
          <div>
            {transitions.map((value) => (
              <form action={statusAction} key={value}>
                <input name="quote_id" type="hidden" value={quoteId} />
                <input name="status" type="hidden" value={value} />
                <button disabled={statusPending} type="submit">
                  {quoteStatusLabels[value]}
                </button>
              </form>
            ))}
          </div>
        </details>
      )}
      {canDeleteQuote(actor, currentStatus ?? "draft") && !archived && (
        <form action={deleteAction}>
          <input name="quote_id" type="hidden" value={quoteId} />
          <button
            aria-label="حذف المسودة"
            className="quote-action-icon quote-action-danger"
            disabled={deletePending}
            onClick={(event) => {
              if (!window.confirm("هل تريد حذف عرض السعر نهائيًا؟ لا يمكن التراجع.")) {
                event.preventDefault();
              }
            }}
            title="حذف"
            type="submit"
          >
            🗑
          </button>
        </form>
      )}
      {canArchiveQuote(actor) && !archived && currentStatus !== "draft" && (
        <form action={archiveAction}>
          <input name="quote_id" type="hidden" value={quoteId} />
          <button
            aria-label="أرشفة العرض"
            className="quote-action-icon"
            disabled={archivePending}
            onClick={(event) => {
              const reason = window.prompt("سبب أرشفة العرض (يُحفظ مع العرض وفي سجل التدقيق):");
              if (!reason || reason.trim().length < 3) {
                event.preventDefault();
                return;
              }
              (event.currentTarget.form?.elements.namedItem("reason") as HTMLInputElement | null)!.value = reason.trim();
            }}
            title="أرشفة"
            type="submit"
          >
            ▣
          </button>
          <input name="reason" type="hidden" />
        </form>
      )}
      {archived && canUnarchiveQuote(actor) && (
        <form action={restoreAction}>
          <input name="quote_id" type="hidden" value={quoteId} />
          <button
            aria-label="استعادة العرض"
            className="quote-action-icon"
            disabled={restorePending}
            onClick={(event) => {
              const reason = window.prompt("سبب استعادة العرض (يُسجَّل في سجل التاريخ). تبقى الحالة السابقة كما هي:");
              if (!reason || reason.trim().length < 3) {
                event.preventDefault();
                return;
              }
              (event.currentTarget.form?.elements.namedItem("reason") as HTMLInputElement | null)!.value = reason.trim();
            }}
            title="استعادة"
            type="submit"
          >
            ↺
          </button>
          <input name="reason" type="hidden" />
        </form>
      )}
      {error && (
        <span className="quote-action-error" role="alert">
          {error}
        </span>
      )}
    </div>
  );
}
