"use client";

import { useState } from "react";
import { OptionalImage } from "@/components/optional-image";
import { saveDeliveryReceipt, type DeliveryItemInput } from "@/app/templates/delivery-receipt/actions";
import { printTemplateFrame } from "@/lib/templates/print-frame";

type Company = {
  nameAr: string;
  nameEn: string;
  crAr: string;
  taxAr: string;
  phone: string;
  logoUrl: string | null;
  signatoryDefault: string;
};

type Item = DeliveryItemInput & { key: number };

const quantityPattern = /^\d{1,9}(\.\d{1,3})?$/;

export function DeliveryReceiptForm({
  canCreate,
  company,
  initialDate,
}: {
  canCreate: boolean;
  company: Company;
  initialDate: string;
}) {
  const [invoiceNumber, setInvoiceNumber] = useState("");
  const [issueDate, setIssueDate] = useState(initialDate);
  const [customerName, setCustomerName] = useState("");
  const [receiverName, setReceiverName] = useState("");
  const [receiverId, setReceiverId] = useState("");
  const [deliveryPlace, setDeliveryPlace] = useState("");
  const [signatory, setSignatory] = useState(company.signatoryDefault);
  const [items, setItems] = useState<Item[]>([{ key: 1, description: "", quantity: "1", notes: "" }]);
  const [nextKey, setNextKey] = useState(2);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  const filledItems = items.filter((item) => item.description.trim());
  const itemsValid = filledItems.length > 0 && filledItems.every((item) => quantityPattern.test(item.quantity.trim()) && Number(item.quantity) > 0);
  const canSubmit = canCreate && !pending && customerName.trim().length >= 2 && itemsValid;
  const logoSrc = company.logoUrl && /^https?:\/\//.test(company.logoUrl) ? company.logoUrl : "/templates/delivery-receipt/logo.png";

  function updateItem(key: number, patch: Partial<DeliveryItemInput>) {
    setItems((current) => current.map((item) => (item.key === key ? { ...item, ...patch } : item)));
  }

  function removeItem(key: number) {
    setItems((current) => (current.length > 1 ? current.filter((item) => item.key !== key) : current));
  }

  function addItem() {
    setItems((current) => [...current, { key: nextKey, description: "", quantity: "1", notes: "" }]);
    setNextKey((value) => value + 1);
  }

  async function handleSave() {
    setError("");
    setPending(true);
    const result = await saveDeliveryReceipt({
      invoiceNumber,
      issueDate,
      customerName,
      receiverName,
      receiverId,
      deliveryPlace,
      items: filledItems.map(({ description, quantity, notes }) => ({ description, quantity, notes })),
    });
    setPending(false);
    if ("error" in result) {
      setError(result.error);
      return;
    }
    setTimeout(() => printTemplateFrame(".delivery-print-root"), 80);
  }

  return (
    <>
    <div className="receipt-layout delivery-layout">
      <section className="receipt-form-card" aria-label="بيانات المحضر">
        <label>
          رقم الفاتورة
          <input maxLength={60} onChange={(event) => setInvoiceNumber(event.target.value)} value={invoiceNumber} />
        </label>
        <label>
          التاريخ
          <input onChange={(event) => setIssueDate(event.target.value)} required type="date" value={issueDate} />
        </label>
        <label>
          اسم العميل
          <input maxLength={180} onChange={(event) => setCustomerName(event.target.value)} required value={customerName} />
        </label>
        <label>
          اسم المستلم
          <input maxLength={180} onChange={(event) => setReceiverName(event.target.value)} value={receiverName} />
        </label>
        <label>
          رقم الهوية / الإقامة
          <input maxLength={40} onChange={(event) => setReceiverId(event.target.value)} value={receiverId} />
        </label>
        <label>
          مكان التسليم
          <input maxLength={300} onChange={(event) => setDeliveryPlace(event.target.value)} value={deliveryPlace} />
        </label>
        <label>
          اسم المسؤول في الشركة (يظهر تحت التوقيع)
          <input maxLength={120} onChange={(event) => setSignatory(event.target.value)} value={signatory} />
        </label>

        {error && <p className="assistant-error" role="alert">{error}</p>}
        <button className="button button-primary" disabled={!canSubmit} onClick={handleSave} type="button">
          {pending ? "جارٍ الحفظ…" : "حفظ وطباعة (PDF)"}
        </button>
        {!canCreate && <p className="muted">ليس لديك صلاحية إصدار المستندات.</p>}
        {!itemsValid && <p className="muted">كل بند يحتاج وصفًا وكمية أكبر من صفر.</p>}
      </section>

      <article className="delivery-sheet delivery-print-root" aria-label="معاينة المحضر">
        <header className="delivery-letterhead">
          <div className="delivery-brand">
            <OptionalImage alt={company.nameAr} src={logoSrc} />
          </div>
          <div className="delivery-company">
            <strong>{company.nameAr}</strong>
            {company.nameEn && <span className="delivery-en">{company.nameEn}</span>}
          </div>
        </header>
        <p className="delivery-meta">
          {[
            company.crAr && `سجل تجاري رقم : ${company.crAr}`,
            company.taxAr && `رقم ضريبي : ${company.taxAr}`,
            company.phone && `جوال : ${company.phone}`,
          ].filter(Boolean).join(" - ")}
        </p>

        <h1 className="delivery-title">محضر أستلام</h1>

        <table className="delivery-info">
          <tbody>
            <tr>
              <th>اسم العميل</th>
              <td colSpan={3}>{customerName}</td>
            </tr>
            <tr>
              <th>رقم الفاتورة</th>
              <td>{invoiceNumber}</td>
              <th>التاريخ</th>
              <td>{formatDate(issueDate)}</td>
            </tr>
            <tr>
              <th>اسم المستلم</th>
              <td>{receiverName}</td>
              <th>رقم الهوية / الإقامة</th>
              <td>{receiverId}</td>
            </tr>
            <tr>
              <th>مكان التسليم</th>
              <td>{deliveryPlace}</td>
              <th>التوقيع</th>
              <td className="delivery-sign-blank" />
            </tr>
          </tbody>
        </table>

        <table className="delivery-items">
          <thead>
            <tr>
              <th className="col-no">م</th>
              <th className="col-desc">وصف الصنف / الجهاز</th>
              <th className="col-qty">الكمية</th>
              <th className="col-notes">ملاحظات</th>
            </tr>
          </thead>
          <tbody>
            {filledItems.map((item, index) => (
              <tr key={item.key}>
                <td className="col-no">{index + 1}</td>
                <td className="col-desc">{item.description}</td>
                <td className="col-qty">{item.quantity}</td>
                <td className="col-notes">{item.notes}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <section className="delivery-ack">
          <strong>إقرار الاستلام</strong>
          <p>
            أقر أنا الموقع أدناه باستلام الأصناف الموضحة أعلاه، وأؤكد أن الكميات والحالة الظاهرة قد تمت مراجعتها عند الاستلام، مع تدوين أي ملاحظات في الجدول أعلاه.
          </p>
        </section>

        <footer className="delivery-signoff">
          <div className="delivery-signoff-block">
            <strong>{company.nameAr}</strong>
            <span>{signatory}</span>
            <div className="delivery-signoff-art">
              <OptionalImage alt="توقيع" className="delivery-signature" src="/templates/delivery-receipt/signature.png" />
              <OptionalImage alt="" className="delivery-stamp" src="/templates/delivery-receipt/stamp.png" />
            </div>
          </div>
        </footer>
      </article>
    </div>

    <div className="delivery-items-wrap">
        <section className="delivery-items-edit" aria-label="بنود المحضر">
            <div className="delivery-items-head">
              <div>
                <strong>البنود</strong>
                <span className="delivery-items-count">{filledItems.length} بند</span>
              </div>
              <button className="button button-primary delivery-add-item" onClick={addItem} type="button">
                ＋ إضافة بند جديد
              </button>
            </div>

            <div className="delivery-item-labels" aria-hidden="true">
              <span />
              <span>وصف الصنف / الجهاز</span>
              <span>الكمية</span>
              <span>ملاحظات</span>
              <span />
            </div>

            {items.map((item, index) => (
              <div className="delivery-item-card" key={item.key}>
                <span className="delivery-item-index">{index + 1}</span>
                <input
                  aria-label={`وصف البند ${index + 1}`}
                  maxLength={300}
                  onChange={(event) => updateItem(item.key, { description: event.target.value })}
                  placeholder="مثال: جهاز علاج بالموجات فوق الصوتية"
                  value={item.description}
                />
                <input
                  aria-label={`كمية البند ${index + 1}`}
                  className="delivery-qty-input"
                  inputMode="decimal"
                  onChange={(event) => updateItem(item.key, { quantity: event.target.value.replace(/[^\d.]/g, "") })}
                  value={item.quantity}
                />
                <input
                  aria-label={`ملاحظات البند ${index + 1}`}
                  maxLength={300}
                  onChange={(event) => updateItem(item.key, { notes: event.target.value })}
                  placeholder="اختياري"
                  value={item.notes}
                />
                <button
                  aria-label={`حذف البند ${index + 1}`}
                  className="button delivery-remove-item"
                  disabled={items.length === 1}
                  onClick={() => removeItem(item.key)}
                  title={items.length === 1 ? "لا يمكن حذف آخر بند" : "حذف هذا البند"}
                  type="button"
                >
                  حذف
                </button>
              </div>
            ))}

            <button className="button delivery-add-item delivery-add-bottom" onClick={addItem} type="button">
              ＋ إضافة بند آخر
            </button>
          </section>

    </div>
    </>
  );
}

function formatDate(value: string) {
  const [year, month, day] = value.split("-");
  return year && month && day ? `${day}\\${month}\\${year}` : "";
}
