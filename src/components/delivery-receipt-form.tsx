"use client";

import { useState } from "react";
import { OptionalImage } from "@/components/optional-image";
import { saveDeliveryReceipt, updateDeliveryReceipt, type DeliveryItemInput } from "@/app/templates/delivery-receipt/actions";
import { archiveTemplatePdf } from "@/lib/templates/archive-files";
import { findTemplateCustomer, type TemplateCustomer } from "@/lib/templates/customer-list";
import { TemplateCustomerField } from "@/components/template-customer-field";
import { downloadTemplatePdf, printTemplateFrame } from "@/lib/templates/print-frame";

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

export type DeliveryReceiptRecord = {
  id: string;
  invoiceNumber: string;
  issueDate: string;
  customerName: string;
  receiverName: string;
  receiverId: string;
  deliveryPlace: string;
  items: DeliveryItemInput[];
};

export function DeliveryReceiptForm({
  canCreate,
  company,
  customers,
  initialDate,
  organizationId,
  record,
}: {
  canCreate: boolean;
  company: Company;
  customers: TemplateCustomer[];
  initialDate: string;
  organizationId: string;
  record?: DeliveryReceiptRecord;
}) {
  const [invoiceNumber, setInvoiceNumber] = useState(record?.invoiceNumber ?? "");
  const [issueDate, setIssueDate] = useState(record?.issueDate ?? initialDate);
  const [customerName, setCustomerName] = useState(record?.customerName ?? "");
  const customerListed = Boolean(findTemplateCustomer(customers, customerName));
  const [receiverName, setReceiverName] = useState(record?.receiverName ?? "");
  const [receiverId, setReceiverId] = useState(record?.receiverId ?? "");
  const [deliveryPlace, setDeliveryPlace] = useState(record?.deliveryPlace ?? "");
  const [signatory, setSignatory] = useState(company.signatoryDefault);
  const initialItems: Item[] = record?.items.length
    ? record.items.map((item, index) => ({ key: index + 1, ...item }))
    : [{ key: 1, description: "", quantity: "1", notes: "" }];
  const [items, setItems] = useState<Item[]>(initialItems);
  const [nextKey, setNextKey] = useState(initialItems.length + 1);
  const [pending, setPending] = useState(false);
  const [archiving, setArchiving] = useState(false);
  // بعد أول حفظ لمحضر جديد نتذكر رقمه، فيصير الحفظ التالي تعديلًا لا محضرًا مكررًا
  const [savedId, setSavedId] = useState<string | null>(null);
  const activeId = record?.id ?? savedId;
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const filledItems = items.filter((item) => item.description.trim());
  const itemsValid = filledItems.length > 0 && filledItems.every((item) => quantityPattern.test(item.quantity.trim()) && Number(item.quantity) > 0);
  const canSubmit = canCreate && !pending && customerListed && itemsValid;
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
    setNotice("");
    setPending(true);
    const input = {
      invoiceNumber,
      issueDate,
      customerName,
      receiverName,
      receiverId,
      deliveryPlace,
      items: filledItems.map(({ description, quantity, notes }) => ({ description, quantity, notes })),
    };
    let documentId: string;
    if (activeId) {
      const result = await updateDeliveryReceipt(activeId, input);
      if ("error" in result) {
        setPending(false);
        setError(result.error);
        return;
      }
      documentId = activeId;
    } else {
      const result = await saveDeliveryReceipt(input);
      if ("error" in result) {
        setPending(false);
        setError(result.error);
        return;
      }
      documentId = result.id;
      setSavedId(result.id);
    }
    // المستند صار محفوظًا: نفتح الفورم فورًا، ونحفظ نسخة PDF في الأرشيف بالخلفية
    setPending(false);
    setArchiving(true);
    setNotice("تم حفظ المحضر. جارٍ حفظ نسخة PDF في الأرشيف…");
    setTimeout(async () => {
      try {
        const archived = await archiveTemplatePdf({
          organizationId,
          documentType: "delivery_receipt",
          documentId,
          sheetSelector: ".delivery-print-root",
        });
        if (archived.error) {
          setError(archived.error);
          setNotice("");
        } else {
          setNotice(`تم حفظ المحضر ونسخة PDF في أرشيف النماذج (نسخة ${archived.revision}).`);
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
    printTemplateFrame(".delivery-print-root");
  }

  async function handleDownload() {
    setError("");
    const message = await downloadTemplatePdf(".delivery-print-root", `محضر-استلام-${invoiceNumber.trim() || "بدون-رقم"}.pdf`);
    if (message) setError(message);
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
          <TemplateCustomerField customers={customers} label="اسم العميل" onChange={(name) => setCustomerName(name)} value={customerName} />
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
        {notice && <p className="muted" role="status">{notice}</p>}
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button className="button button-primary" disabled={!canSubmit || archiving} onClick={handleSave} type="button">
            {pending ? "جارٍ الحفظ…" : archiving ? "جارٍ حفظ PDF…" : activeId ? "حفظ التعديل" : "حفظ"}
          </button>
          <button className="button" disabled={pending || !itemsValid} onClick={handlePrint} type="button">
            طباعة
          </button>
          <button className="button" disabled={pending || !itemsValid} onClick={handleDownload} type="button">
            تنزيل PDF
          </button>
        </div>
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
