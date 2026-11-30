"use client";

import { useState } from "react";
import { OptionalImage } from "@/components/optional-image";
import { saveReceiptVoucher } from "@/app/templates/receipt-voucher/actions";
import { amountInWords } from "@/lib/quotes/amount-words";
import { printTemplateFrame } from "@/lib/templates/print-frame";

type Company = {
  nameAr: string;
  taxAr: string;
  crAr: string;
  addressAr: string;
};

const amountPattern = /^\d{1,12}(\.\d{1,2})?$/;

export function ReceiptVoucherForm({
  canCreate,
  company,
  initialDate,
  initialNumber,
}: {
  canCreate: boolean;
  company: Company;
  initialDate: string;
  initialNumber: number;
}) {
  const [voucherNumber, setVoucherNumber] = useState(String(initialNumber));
  const [issueDate, setIssueDate] = useState(initialDate);
  const [customerName, setCustomerName] = useState("");
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [savedNumber, setSavedNumber] = useState<number | null>(null);

  const validAmount = amountPattern.test(amount.trim()) && Number(amount) > 0;
  const normalizedAmount = validAmount ? Number(amount).toFixed(2) : "";
  const words = validAmount ? amountInWords(normalizedAmount, "ar", "SAR") : null;
  const displayNumber = String(savedNumber ?? voucherNumber).padStart(6, "0");
  const displayAmount = validAmount ? formatAmount(normalizedAmount) : "";

  async function handleSave() {
    setError("");
    setPending(true);
    const result = await saveReceiptVoucher({ voucherNumber, issueDate, customerName, amount, reason });
    setPending(false);
    if ("error" in result) {
      setError(result.error);
      return;
    }
    setSavedNumber(result.number);
    setTimeout(() => printTemplateFrame(".receipt-print-area"), 80);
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
        <label>
          اسم العميل
          <input
            maxLength={180}
            onChange={(event) => setCustomerName(event.target.value)}
            placeholder="اسم الشخص الذي استلمنا منه المبلغ"
            required
            value={customerName}
          />
        </label>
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

        <button
          className="button button-primary"
          disabled={!canCreate || pending || !validAmount || !customerName.trim() || !voucherNumber}
          onClick={handleSave}
          type="button"
        >
          {pending ? "جارٍ الحفظ…" : "حفظ وطباعة (PDF)"}
        </button>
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
