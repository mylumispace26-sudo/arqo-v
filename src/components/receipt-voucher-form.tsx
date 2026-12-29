"use client";

import { useState } from "react";
import { OptionalImage } from "@/components/optional-image";
import { saveReceiptVoucher, updateReceiptVoucher } from "@/app/templates/receipt-voucher/actions";
import { amountInWords } from "@/lib/quotes/amount-words";
import { archiveTemplatePdf } from "@/lib/templates/archive-files";
import { A5_LANDSCAPE_TEMPLATE_PAGE, downloadTemplatePdf, printTemplateFrame } from "@/lib/templates/print-frame";
import { findTemplateCustomer, type TemplateCustomer } from "@/lib/templates/customer-list";
import { TemplateCustomerField } from "@/components/template-customer-field";

type Company = {
  nameAr: string;
  taxAr: string;
  crAr: string;
  addressAr: string;
};

const amountPattern = /^\d{1,12}(\.\d{1,2})?$/;

export type ReceiptVoucherRecord = {
  id: string;
  voucherNumber: number;
  issueDate: string;
  customerName: string;
  amount: string;
  reason: string;
};

export function ReceiptVoucherForm({
  canCreate,
  company,
  customers,
  initialDate,
  initialNumber,
  organizationId,
  record,
}: {
  canCreate: boolean;
  company: Company;
  customers: TemplateCustomer[];
  initialDate: string;
  initialNumber: number;
  organizationId: string;
  record?: ReceiptVoucherRecord;
}) {
  const [voucherNumber, setVoucherNumber] = useState(String(record?.voucherNumber ?? initialNumber));
  const [issueDate, setIssueDate] = useState(record?.issueDate ?? initialDate);
  const [customerName, setCustomerName] = useState(record?.customerName ?? "");
  const customerListed = Boolean(findTemplateCustomer(customers, customerName));
  const [amount, setAmount] = useState(record?.amount ?? "");
  const [reason, setReason] = useState(record?.reason ?? "");
  const [pending, setPending] = useState(false);
  const [archiving, setArchiving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [savedNumber, setSavedNumber] = useState<number | null>(null);
  // بعد أول حفظ لسند جديد نتذكر رقمه، فيصير الحفظ التالي تعديلًا لا سندًا مكررًا
  const [savedId, setSavedId] = useState<string | null>(null);
  const activeId = record?.id ?? savedId;

  const validAmount = amountPattern.test(amount.trim()) && Number(amount) > 0;
  const normalizedAmount = validAmount ? Number(amount).toFixed(2) : "";
  const words = validAmount ? amountInWords(normalizedAmount, "ar", "SAR") : null;
  const displayNumber = String(savedNumber ?? voucherNumber).padStart(6, "0");
  const displayAmount = validAmount ? formatAmount(normalizedAmount) : "";

  async function handleSave() {
    setError("");
    setNotice("");
    setPending(true);
    const input = { voucherNumber, issueDate, customerName, amount, reason };
    let documentId: string;
    if (activeId) {
      const result = await updateReceiptVoucher(activeId, input);
      if ("error" in result) {
        setPending(false);
        setError(result.error);
        return;
      }
      documentId = activeId;
    } else {
      const result = await saveReceiptVoucher(input);
      if ("error" in result) {
        setPending(false);
        setError(result.error);
        return;
      }
      documentId = result.id;
      setSavedId(result.id);
      setSavedNumber(result.number);
    }
    // المستند صار محفوظًا: نفتح الفورم فورًا، ونحفظ نسخة PDF في الأرشيف بالخلفية
    setPending(false);
    setArchiving(true);
    setNotice("تم حفظ السند. جارٍ حفظ نسخة PDF في الأرشيف…");
    setTimeout(async () => {
      try {
        const archived = await archiveTemplatePdf({
          organizationId,
          documentType: "receipt_voucher",
          documentId,
          sheetSelector: ".receipt-print-area",
          page: A5_LANDSCAPE_TEMPLATE_PAGE,
        });
        if (archived.error) {
          setError(archived.error);
          setNotice("");
        } else {
          setNotice(`تم حفظ السند ونسخة PDF في أرشيف النماذج (نسخة ${archived.revision}).`);
        }
      } catch (caught) {
        setError(`تعذر حفظ نسخة PDF في الأرشيف: ${caught instanceof Error ? caught.message : "خطأ غير معروف"}`);
        setNotice("");
      } finally {
        setArchiving(false);
      }
    }, 120);
  }

  function handlePrint() {
    setError("");
    printTemplateFrame(".receipt-print-area", A5_LANDSCAPE_TEMPLATE_PAGE);
  }

  async function handleDownload() {
    setError("");
    const message = await downloadTemplatePdf(
      ".receipt-print-area",
      `سند-قبض-${displayNumber}.pdf`,
      A5_LANDSCAPE_TEMPLATE_PAGE,
    );
    if (message) setError(message);
  }

  return (
    <div className="receipt-layout">
      <section className="receipt-form-card" aria-label="بيانات السند">
        <label>
          رقم السند
          <input
            inputMode="numeric"
            min={1}
            name="voucher_number"
            onChange={(event) => {
              setSavedNumber(null);
              setVoucherNumber(event.target.value.replace(/\D/g, ""));
            }}
            required
            type="number"
            value={voucherNumber}
          />
          <small className="muted">يُقترح الرقم التالي تلقائيًا، ويمكنك تغييره.</small>
        </label>
        <label>
          التاريخ
          <input onChange={(event) => setIssueDate(event.target.value)} required type="date" value={issueDate} />
        </label>
        <TemplateCustomerField customers={customers} label="اسم العميل" onChange={(name) => setCustomerName(name)} value={customerName} />
        <label>
          المبلغ (بالريال السعودي)
          <input
            inputMode="decimal"
            onChange={(event) => setAmount(event.target.value.replace(/[^\d.]/g, ""))}
            placeholder="مثال: 38100"
            required
            value={amount}
          />
          <small className="muted">{words ? `${words}` : "اكتب المبلغ بالأرقام وسيُكتب بالكلمات تلقائيًا."}</small>
        </label>
        <label>
          وذلك مقابل (اختياري)
          <textarea
            maxLength={500}
            onChange={(event) => setReason(event.target.value)}
            placeholder="مثال: استلام مبلغ دفعة أولى من أجهزة علاج طبيعي"
            rows={2}
            value={reason}
          />
        </label>

        {error && <p className="assistant-error" role="alert">{error}</p>}
        {notice && <p className="muted" role="status">{notice}</p>}

        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button
            className="button button-primary"
            disabled={!canCreate || pending || archiving || !validAmount || !customerListed || !voucherNumber}
            onClick={handleSave}
            type="button"
          >
            {pending ? "جارٍ الحفظ…" : archiving ? "جارٍ حفظ PDF…" : activeId ? "حفظ التعديل" : "حفظ"}
          </button>
          <button className="button" disabled={pending || !validAmount} onClick={handlePrint} type="button">
            طباعة
          </button>
          <button className="button" disabled={pending || !validAmount} onClick={handleDownload} type="button">
            تنزيل PDF
          </button>
        </div>
        {!canCreate && <p className="muted">ليس لديك صلاحية إصدار المستندات.</p>}
      </section>

      <article className="receipt-sheet receipt-print-area" aria-label="معاينة السند">
        <header className="receipt-head">
          <div className="receipt-company">
            <strong>{company.nameAr}</strong>
            {company.taxAr && <span>الرقم الضريبي: {company.taxAr}</span>}
            {company.crAr && <span>السجل التجاري: {company.crAr}</span>}
            {company.addressAr && <span>العنوان: {company.addressAr}</span>}
          </div>
          <div className="receipt-title">
            <u>سند قبض</u>
            <span>
              <b>رقم:</b> {displayNumber}
            </span>
          </div>
        </header>

        <div className="receipt-body">
          <p>
            <b>استلمنا من السيد:</b> {customerName}
          </p>
          <p>
            <b>مبلغ وقدره:</b> {displayAmount} ريال <span className="receipt-words"><b>فقط:</b> {words ?? ""}</span>
          </p>
          <p>
            <b>بتاريخ:</b> {formatDate(issueDate)}
          </p>
          {reason.trim() && (
            <p>
              <b>وذلك مقابل:</b> {reason}
            </p>
          )}
        </div>

        <table className="receipt-sign">
          <tbody>
            <tr>
              <th>أمين الصندوق</th>
              <th>توقيع المستلم</th>
            </tr>
            <tr>
              <td className="receipt-sign-cell">
                <span className="receipt-blank" />
                <OptionalImage alt="" className="receipt-stamp" src="/templates/receipt-voucher/stamp.png" />
              </td>
              <td className="receipt-sign-cell">
                <OptionalImage alt="توقيع" className="receipt-signature" src="/templates/receipt-voucher/signature.png" />
              </td>
            </tr>
          </tbody>
        </table>
      </article>
    </div>
  );
}

function formatAmount(value: string) {
  const [whole, fraction] = value.split(".");
  const grouped = Number(whole).toLocaleString("en-US");
  return fraction && Number(fraction) !== 0 ? `${grouped}.${fraction}` : grouped;
}

function formatDate(value: string) {
  const [year, month, day] = value.split("-");
  return year && month && day ? `${day}/${month}/${year}` : "";
}
