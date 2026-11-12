"use client";

import { useState, useTransition, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import {
  approveAndImportProductImport,
  cancelProductImport,
  resumeProductImport,
  setProductImportItemDecision,
  updateProductImportItem,
  type ImportResult,
} from "@/app/products/import/actions";

export type ReviewItem = {
  id: string;
  page_number: number;
  row_index: number;
  name_ar: string | null;
  name_en: string | null;
  sku: string | null;
  model: string | null;
  barcode: string | null;
  description: string | null;
  category_name: string | null;
  manufacturer: string | null;
  supplier_name: string | null;
  purchase_price: number | null;
  sale_price: number | null;
  currency_code: string | null;
  tax_rate: number | null;
  tax_label: string | null;
  unit: string | null;
  quantity: number | null;
  specs: string | null;
  dimensions: string | null;
  weight: string | null;
  warranty: string | null;
  confidence: number;
  review_reasons: string[];
  matched_product_id: string | null;
  matched_product_name: string | null;
  match_reason: string | null;
  decision: "pending" | "create" | "link" | "skip";
  decision_error: string | null;
  imported_at: string | null;
  field_sources: Record<string, { page: number; text: string }> | null;
};

type Filter = "all" | "review" | "pending" | "duplicates";

const decisionLabels: Record<ReviewItem["decision"], string> = {
  pending: "بانتظار قرار",
  create: "إنشاء منتج جديد",
  link: "ربط بمنتج موجود",
  skip: "تخطّي",
};

const editableKeys = [
  "name_ar", "name_en", "sku", "model", "barcode", "sale_price", "purchase_price", "currency_code",
  "tax_rate", "unit", "quantity", "manufacturer", "category_name", "description", "specs",
] as const;

function money(value: number | null, currency: string | null) {
  if (value === null) return "—";
  return `${new Intl.NumberFormat("ar-SA-u-nu-latn", { maximumFractionDigits: 2 }).format(value)}${currency ? ` ${currency}` : ""}`;
}

export function ProductImportReview({
  jobId,
  jobStatus,
  items,
  canEdit,
}: {
  jobId: string;
  jobStatus: string;
  items: ReviewItem[];
  canEdit: boolean;
}) {
  const router = useRouter();
  const [filter, setFilter] = useState<Filter>("all");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [message, setMessage] = useState<ImportResult | null>(null);
  const [pending, startTransition] = useTransition();
  const reviewable = jobStatus === "review" && canEdit;

  const counts = {
    total: items.length,
    pending: items.filter((item) => item.decision === "pending").length,
    create: items.filter((item) => item.decision === "create").length,
    link: items.filter((item) => item.decision === "link").length,
    skip: items.filter((item) => item.decision === "skip").length,
    review: items.filter((item) => item.review_reasons.length > 0).length,
    duplicates: items.filter((item) => item.matched_product_id || item.review_reasons.some((r) => r.includes("مكرر"))).length,
  };

  const visible = items.filter((item) => {
    if (filter === "review") return item.review_reasons.length > 0;
    if (filter === "pending") return item.decision === "pending";
    if (filter === "duplicates") return Boolean(item.matched_product_id) || item.review_reasons.some((r) => r.includes("مكرر"));
    return true;
  });

  function run(action: () => Promise<ImportResult>) {
    startTransition(async () => {
      const result = await action();
      setMessage(result);
      router.refresh();
    });
  }

  function decide(item: ReviewItem, decision: ReviewItem["decision"]) {
    run(() => setProductImportItemDecision(item.id, jobId, decision, decision === "link" ? item.matched_product_id : null));
  }

  function saveEdit(event: FormEvent<HTMLFormElement>, item: ReviewItem) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    startTransition(async () => {
      const result = await updateProductImportItem(item.id, jobId, formData);
      setMessage(result);
      if (!result.error) setEditingId(null);
      router.refresh();
    });
  }

  const approvalBlocked = counts.pending > 0 || counts.create === 0;

  function approve() {
    const confirmText = `سيُنشأ ${counts.create} منتجًا جديدًا في كتالوج الشركة، ويُتخطى ${counts.skip + counts.link} بندًا (ربط أو تخطٍّ) دون تعديل المنتجات الموجودة. هل تعتمد الاستيراد؟`;
    if (!window.confirm(confirmText)) return;
    run(() => approveAndImportProductImport(jobId));
  }

  return (
    <section className="product-import-review">
      <div className="product-import-summary">
        <span><strong>{counts.total}</strong> بند</span>
        <span><strong>{counts.create}</strong> للإنشاء</span>
        <span><strong>{counts.link}</strong> للربط</span>
        <span><strong>{counts.skip}</strong> متخطّى</span>
        <span className={counts.pending ? "is-warning" : ""}><strong>{counts.pending}</strong> بانتظار قرار</span>
        <span className={counts.review ? "is-warning" : ""}><strong>{counts.review}</strong> تحتاج مراجعة</span>
        <span><strong>{counts.duplicates}</strong> مكرر أو يشبه موجودًا</span>
      </div>

      <div className="product-import-toolbar">
        <div className="product-import-filters" role="tablist">
          {(["all", "review", "pending", "duplicates"] as Filter[]).map((value) => (
            <button
              aria-selected={filter === value}
              className={`button${filter === value ? " button-primary" : ""}`}
              key={value}
              onClick={() => setFilter(value)}
              role="tab"
              type="button"
            >
              {{ all: "الكل", review: "تحتاج مراجعة", pending: "بانتظار قرار", duplicates: "مكررات" }[value]}
            </button>
          ))}
        </div>
        {reviewable && (
          <div className="product-import-actions">
            <button className="button button-primary" disabled={pending || approvalBlocked} onClick={approve} type="button">
              اعتماد واستيراد {counts.create} منتج
            </button>
            <button className="button" disabled={pending} onClick={() => run(() => cancelProductImport(jobId))} type="button">
              إلغاء العملية
            </button>
          </div>
        )}
        {jobStatus === "importing" && canEdit && (
          <button className="button button-primary" disabled={pending} onClick={() => run(() => resumeProductImport(jobId))} type="button">
            استئناف الاستيراد المتوقف
          </button>
        )}
      </div>

      {approvalBlocked && reviewable && (
        <p className="muted">
          {counts.pending > 0
            ? `حدّد قرارًا لكل بند قبل الاعتماد (${counts.pending} بانتظار قرار).`
            : "لا توجد بنود محددة للإنشاء. اختر إنشاء منتج جديد لبند واحد على الأقل."}
        </p>
      )}
      {message?.error && <p className="assistant-error" role="alert">{message.error}</p>}
      {message?.success && <p role="status">{message.success}</p>}

      <div className="product-import-table-wrap">
        <table className="product-import-table">
          <thead>
            <tr>
              <th>الصفحة</th>
              <th>الاسم</th>
              <th>الرمز / الموديل</th>
              <th>سعر البيع</th>
              <th>سعر الشراء</th>
              <th>الضريبة</th>
              <th>الثقة</th>
              <th>ملاحظات المراجعة</th>
              <th>القرار</th>
            </tr>
          </thead>
          <tbody>
            {visible.length === 0 && (
              <tr>
                <td colSpan={9} className="muted">لا توجد بنود في هذا العرض.</td>
              </tr>
            )}
            {visible.map((item) => (
              <ItemRows
                canEdit={reviewable}
                disabled={pending}
                editing={editingId === item.id}
                item={item}
                key={item.id}
                onDecide={(decision) => decide(item, decision)}
                onEdit={() => setEditingId(editingId === item.id ? null : item.id)}
                onSave={(event) => saveEdit(event, item)}
              />
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function ItemRows({
  item,
  canEdit,
  editing,
  disabled,
  onEdit,
  onSave,
  onDecide,
}: {
  item: ReviewItem;
  canEdit: boolean;
  editing: boolean;
  disabled: boolean;
  onEdit: () => void;
  onSave: (event: FormEvent<HTMLFormElement>) => void;
  onDecide: (decision: ReviewItem["decision"]) => void;
}) {
  const name = item.name_ar ?? item.name_en ?? "(بلا اسم)";
  const confidencePercent = Math.round(item.confidence * 100);
  return (
    <>
      <tr className={item.review_reasons.length ? "needs-review" : undefined}>
        <td>{item.page_number}</td>
        <td>
          <strong>{name}</strong>
          {item.name_en && item.name_ar && <div className="muted">{item.name_en}</div>}
          {item.matched_product_name && (
            <div className="product-import-match">يشبه: {item.matched_product_name}{item.match_reason ? ` (${item.match_reason})` : ""}</div>
          )}
          {item.imported_at && <div className="product-import-imported">تم إنشاؤه كمنتج</div>}
        </td>
        <td dir="ltr">{[item.sku, item.model].filter(Boolean).join(" / ") || "—"}</td>
        <td>{money(item.sale_price, item.currency_code)}</td>
        <td>{money(item.purchase_price, item.currency_code)}</td>
        <td>{item.tax_rate === null ? "—" : `${item.tax_rate}%`}</td>
        <td>
          <span className="product-import-confidence" title={`ثقة الاستخراج ${confidencePercent}%`}>
            <span style={{ width: `${confidencePercent}%` }} />
          </span>
          <span className="muted">{confidencePercent}%</span>
        </td>
        <td>
          {item.review_reasons.length ? (
            <ul className="product-import-reasons">
              {item.review_reasons.map((reason) => <li key={reason}>{reason}</li>)}
            </ul>
          ) : (
            <span className="muted">لا ملاحظات</span>
          )}
          {item.decision_error && <div className="assistant-error">{item.decision_error}</div>}
        </td>
        <td>
          {canEdit && !item.imported_at ? (
            <div className="product-import-decision">
              <select
                aria-label="قرار البند"
                disabled={disabled}
                onChange={(event) => onDecide(event.target.value as ReviewItem["decision"])}
                value={item.decision}
              >
                <option value="pending">{decisionLabels.pending}</option>
                <option value="create">{decisionLabels.create}</option>
                <option disabled={!item.matched_product_id} value="link">{decisionLabels.link}</option>
                <option value="skip">{decisionLabels.skip}</option>
              </select>
              <button className="button" disabled={disabled} onClick={onEdit} type="button">
                {editing ? "إغلاق" : "تعديل"}
              </button>
            </div>
          ) : (
            <span>{decisionLabels[item.decision]}</span>
          )}
        </td>
      </tr>
      {editing && canEdit && (
        <tr className="product-import-edit-row">
          <td colSpan={9}>
            <form className="product-import-edit" onSubmit={onSave}>
              {editableKeys.map((key) => (
                <label key={key}>
                  {fieldLabel(key)}
                  <input
                    defaultValue={String(item[key] ?? "")}
                    dir={key === "sku" || key === "model" || key === "barcode" || key.endsWith("price") ? "ltr" : undefined}
                    name={key}
                    type="text"
                  />
                </label>
              ))}
              <p className="muted product-import-source">
                المصدر: صفحة {item.page_number}، صف {item.row_index + 1}
                {item.field_sources?.sale_price ? ` — السعر كما ورد: "${item.field_sources.sale_price.text}"` : ""}
              </p>
              <button className="button button-primary" disabled={disabled} type="submit">حفظ التعديل</button>
            </form>
          </td>
        </tr>
      )}
    </>
  );
}

function fieldLabel(key: (typeof editableKeys)[number]) {
  const labels: Record<(typeof editableKeys)[number], string> = {
    name_ar: "الاسم العربي",
    name_en: "الاسم الإنجليزي",
    sku: "رمز المنتج SKU",
    model: "الموديل",
    barcode: "الباركود",
    sale_price: "سعر البيع",
    purchase_price: "سعر الشراء",
    currency_code: "العملة (ثلاثة أحرف)",
    tax_rate: "نسبة الضريبة %",
    unit: "الوحدة",
    quantity: "الكمية",
    manufacturer: "الشركة المصنعة",
    category_name: "التصنيف",
    description: "الوصف",
    specs: "المواصفات",
  };
  return labels[key];
}
