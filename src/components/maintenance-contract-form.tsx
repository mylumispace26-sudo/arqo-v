"use client";

import { useState } from "react";
import { OptionalImage } from "@/components/optional-image";
import {
  saveMaintenanceContract,
  updateMaintenanceContract,
  type MaintenanceContractInput,
  type MaintenanceItemInput,
} from "@/app/templates/maintenance-contract/actions";
import { archiveTemplatePdf } from "@/lib/templates/archive-files";
import { downloadTemplatePdf, printTemplateFrame } from "@/lib/templates/print-frame";
import { findTemplateCustomer, templateCustomerAddress, type TemplateCustomer } from "@/lib/templates/customer-list";
import { TemplateCustomerField } from "@/components/template-customer-field";
import { MADMAK_IDENTITY } from "@/lib/templates/company-identity";

type Company = {
  nameAr: string;
  nameEn: string;
  crAr: string;
  taxAr: string;
  phone: string;
  address: string;
  email: string;
  logoUrl: string | null;
};

type Item = MaintenanceItemInput & { key: number };

export type MaintenanceContractRecord = {
  id: string;
  contractNumber: string;
  customerName: string;
  customerAddress: string;
  customerPhone: string;
  customerEmail: string;
  invoiceNumber: string;
  startDate: string;
  endDate: string;
  salesRepresentative: string;
  annualVisits: string;
  contractValue: string;
  paymentMethod: string;
  items: MaintenanceItemInput[];
};

const visitOptions = Array.from({ length: 12 }, (_, index) => String(index + 1));

const emptyItem = (): MaintenanceItemInput => ({ code: "", name: "", quantity: "", unit: "", lot: "" });

export function MaintenanceContractForm({
  canCreate,
  company,
  customers,
  organizationId,
  record,
}: {
  canCreate: boolean;
  company: Company;
  customers: TemplateCustomer[];
  organizationId: string;
  record?: MaintenanceContractRecord;
}) {
  // رقم العقد يُعطى تلقائيًا عند أول حفظ، ويبقى ثابتًا بعدها
  const [contractNumber, setContractNumber] = useState(record?.contractNumber ?? "");
  const [customerName, setCustomerName] = useState(record?.customerName ?? "");
  const [customerAddress, setCustomerAddress] = useState(record?.customerAddress ?? "");
  const [customerPhone, setCustomerPhone] = useState(record?.customerPhone ?? "");
  const [customerEmail, setCustomerEmail] = useState(record?.customerEmail ?? "");
  const [invoiceNumber, setInvoiceNumber] = useState(record?.invoiceNumber ?? "");
  const [startDate, setStartDate] = useState(record?.startDate ?? "");
  const [endDate, setEndDate] = useState(record?.endDate ?? "");
  const [salesRepresentative, setSalesRepresentative] = useState(record?.salesRepresentative ?? "");
  // عدد الزيارات السنوية اختياري: "" تعني غير محدد
  const [annualVisits, setAnnualVisits] = useState(record?.annualVisits ?? "");
  const [contractValue, setContractValue] = useState(record?.contractValue ?? "");
  const [paymentMethod, setPaymentMethod] = useState(record?.paymentMethod ?? "");

  const initialItems: Item[] = record?.items.length
    ? record.items.map((item, index) => ({ key: index + 1, ...item }))
    : [{ key: 1, ...emptyItem() }];
  const [items, setItems] = useState<Item[]>(initialItems);
  const [nextKey, setNextKey] = useState(initialItems.length + 1);

  const [pending, setPending] = useState(false);
  const [archiving, setArchiving] = useState(false);
  // بعد أول حفظ لمستند جديد نتذكر رقمه، فيصير الحفظ التالي تعديلًا لا نسخة مكررة
  const [savedId, setSavedId] = useState<string | null>(null);
  const activeId = record?.id ?? savedId;
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const filledItems = items.filter((item) => Object.values(item).some((value) => typeof value === "string" && value.trim()));
  const ready = customerName.trim().length >= 2 && Boolean(findTemplateCustomer(customers, customerName));

  // اختيار العميل من القائمة يملأ عنوانه وهاتفه وبريده (قابلة للتعديل بعدها)
  function selectCustomer(name: string, customer: TemplateCustomer | null) {
    setCustomerName(name);
    if (customer) {
      setCustomerAddress(templateCustomerAddress(customer));
      setCustomerPhone(customer.phone ?? "");
      setCustomerEmail(customer.email ?? "");
    }
  }
  // الجدول المطبوع يبدأ ببند واحد ويكبر حسب البنود المضافة
  const printRows = Math.max(1, filledItems.length);
  const logoSrc = company.logoUrl && /^https?:\/\//.test(company.logoUrl) ? company.logoUrl : "/templates/delivery-receipt/logo.png";

  function updateItem(key: number, patch: Partial<MaintenanceItemInput>) {
    setItems((current) => current.map((item) => (item.key === key ? { ...item, ...patch } : item)));
  }

  function removeItem(key: number) {
    setItems((current) => (current.length > 1 ? current.filter((item) => item.key !== key) : current));
  }

  function addItem() {
    setItems((current) => [...current, { key: nextKey, ...emptyItem() }]);
    setNextKey((value) => value + 1);
  }

  function buildInput(): MaintenanceContractInput {
    return {
      customerName,
      customerAddress,
      customerPhone,
      customerEmail,
      invoiceNumber,
      startDate,
      endDate,
      salesRepresentative,
      annualVisits,
      contractValue,
      paymentMethod,
      items: filledItems.map(({ code, name, quantity, unit, lot }) => ({ code, name, quantity, unit, lot })),
    };
  }

  async function handleSave() {
    setError("");
    setNotice("");
    setPending(true);
    const input = buildInput();
    let documentId: string;
    if (activeId) {
      const result = await updateMaintenanceContract(activeId, input);
      if ("error" in result) {
        setPending(false);
        setError(result.error);
        return;
      }
      documentId = activeId;
    } else {
      const result = await saveMaintenanceContract(input);
      if ("error" in result) {
        setPending(false);
        setError(result.error);
        return;
      }
      documentId = result.id;
      setSavedId(result.id);
      setContractNumber(result.contractNumber);
    }
    // المستند صار محفوظًا: نحفظ نسخة PDF في الأرشيف بالخلفية
    setPending(false);
    setArchiving(true);
    setNotice("تم حفظ العقد. جارٍ حفظ نسخة PDF في الأرشيف…");
    setTimeout(async () => {
      try {
        const archived = await archiveTemplatePdf({
          organizationId,
          documentType: "maintenance_contract",
          documentId,
          sheetSelector: ".maintenance-print-root",
        });
        if (archived.error) {
          setError(archived.error);
          setNotice("");
        } else {
          setNotice(`تم حفظ العقد ونسخة PDF في أرشيف النماذج (نسخة ${archived.revision}).`);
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
    printTemplateFrame(".maintenance-print-root");
  }

  async function handleDownload() {
    setError("");
    const message = await downloadTemplatePdf(
      ".maintenance-print-root",
      `عقد-صيانة-${contractNumber || invoiceNumber.trim() || "بدون-رقم"}.pdf`,
    );
    if (message) setError(message);
  }


  return (
    <>
      <div className="receipt-layout maintenance-layout">
        <section className="receipt-form-card" aria-label="بيانات عقد الصيانة">
          <h3 className="maintenance-form-title">بيانات العقد</h3>
          <div className="maintenance-number-field">
            <span>رقم العقد</span>
            <strong dir="ltr">{contractNumber || "يُعطى تلقائيًا عند الحفظ"}</strong>
          </div>
          <label>
            الفاتورة المرتبطة
            <input maxLength={60} onChange={(event) => setInvoiceNumber(event.target.value)} value={invoiceNumber} />
          </label>
          <label>
            المندوب
            <input maxLength={120} onChange={(event) => setSalesRepresentative(event.target.value)} value={salesRepresentative} />
          </label>
          <label>
            تاريخ البداية
            <input onChange={(event) => setStartDate(event.target.value)} type="date" value={startDate} />
          </label>
          <label>
            تاريخ انتهاء العقد
            <input onChange={(event) => setEndDate(event.target.value)} type="date" value={endDate} />
          </label>

          <h3 className="maintenance-form-title">بيانات العميل</h3>
          <TemplateCustomerField customers={customers} label="اسم العميل" onChange={selectCustomer} value={customerName} />
          <label>
            العنوان
            <input maxLength={300} onChange={(event) => setCustomerAddress(event.target.value)} value={customerAddress} />
          </label>
          <label>
            الهاتف
            <input maxLength={40} onChange={(event) => setCustomerPhone(event.target.value)} value={customerPhone} />
          </label>
          <label>
            البريد الإلكتروني
            <input maxLength={120} onChange={(event) => setCustomerEmail(event.target.value)} value={customerEmail} />
          </label>

          <h3 className="maintenance-form-title">شروط العقد</h3>
          <label>
            عدد الزيارات السنوية (اختياري)
            <select onChange={(event) => setAnnualVisits(event.target.value)} value={annualVisits}>
              <option value="">غير محدد</option>
              {visitOptions.map((value) => (
                <option key={value} value={value}>{value}</option>
              ))}
            </select>
          </label>
          <label>
            قيمة العقد (ر.س)
            <input dir="ltr" inputMode="decimal" maxLength={20} onChange={(event) => setContractValue(event.target.value)} value={contractValue} />
          </label>
          <label>
            طريقة الدفع
            <input maxLength={120} onChange={(event) => setPaymentMethod(event.target.value)} value={paymentMethod} />
          </label>


          {error && <p className="assistant-error" role="alert">{error}</p>}
          {notice && <p className="muted" role="status">{notice}</p>}
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button className="button button-primary" disabled={!canCreate || pending || archiving || !ready} onClick={handleSave} type="button">
              {pending ? "جارٍ الحفظ…" : archiving ? "جارٍ حفظ PDF…" : activeId ? "حفظ التعديل" : "حفظ"}
            </button>
            <button className="button" disabled={pending || !ready} onClick={handlePrint} type="button">
              طباعة
            </button>
            <button className="button" disabled={pending || !ready} onClick={handleDownload} type="button">
              تنزيل PDF
            </button>
          </div>
          {!canCreate && <p className="muted">ليس لديك صلاحية إصدار المستندات.</p>}
          {!ready && <p className="muted">اختر العميل من قائمة العملاء لتفعيل الحفظ.</p>}
        </section>

        <article className="maintenance-sheet maintenance-print-root" aria-label="معاينة عقد الصيانة">
          <header className="maintenance-head">
            <OptionalImage alt={MADMAK_IDENTITY.nameAr} className="maintenance-logo" src={logoSrc} />
            <h1 className="maintenance-title">
              عقد صيانة بضائع مباعة <span>— Maintenance Contract</span>
            </h1>
            <p className="maintenance-meta">
              {MADMAK_IDENTITY.address} — {MADMAK_IDENTITY.email} — الهاتف {MADMAK_IDENTITY.phone}
            </p>
            <p className="maintenance-meta">
              السجل التجاري: {MADMAK_IDENTITY.commercialRegistration} — الرقم الضريبي: {MADMAK_IDENTITY.taxNumber}
            </p>
          </header>

          <div className="maintenance-info">
            <dl>
              <div><dt>رقم العقد</dt><dd dir="ltr">{contractNumber || "\u00a0"}</dd></div>
              <div><dt>العميل</dt><dd>{customerName.trim() || "\u00a0"}</dd></div>
              <div><dt>العنوان</dt><dd>{customerAddress.trim() || "\u00a0"}</dd></div>
              <div><dt>الهاتف</dt><dd dir="ltr">{customerPhone.trim() || "\u00a0"}</dd></div>
              <div><dt>البريد</dt><dd dir="ltr">{customerEmail.trim() || "\u00a0"}</dd></div>
            </dl>
            <dl>
              <div><dt>من (الشركة)</dt><dd>{MADMAK_IDENTITY.nameAr}</dd></div>
              <div><dt>الهاتف</dt><dd dir="ltr">{MADMAK_IDENTITY.phone}</dd></div>
              <div><dt>السجل التجاري</dt><dd dir="ltr">{MADMAK_IDENTITY.commercialRegistration}</dd></div>
              <div><dt>الرقم الضريبي</dt><dd dir="ltr">{MADMAK_IDENTITY.taxNumber}</dd></div>
              <div><dt>الفاتورة المرتبطة</dt><dd>{invoiceNumber.trim() || "\u00a0"}</dd></div>
            </dl>
            <dl>
              <div><dt>تاريخ البداية</dt><dd dir="ltr">{startDate || "\u00a0"}</dd></div>
              <div><dt>تاريخ انتهاء العقد</dt><dd dir="ltr">{endDate || "\u00a0"}</dd></div>
              <div><dt>المندوب</dt><dd>{salesRepresentative.trim() || "\u00a0"}</dd></div>
            </dl>
          </div>

          <div className="maintenance-boxes">
            <div>
              <strong>مدة العقد</strong>
              <span>من: <b dir="ltr">{startDate || "…………………"}</b></span>
              <span>إلى: <b dir="ltr">{endDate || "…………………"}</b></span>
            </div>
            <div>
              <strong>قيمة العقد</strong>
              <span>{contractValue.trim() ? `${contractValue.trim()} ر.س` : "……………… ر.س"}</span>
            </div>
            {/* عدد الزيارات اختياري: إن لم يُختر لا يظهر في العقد */}
            {annualVisits && (
              <div>
                <strong>عدد الزيارات السنوية</strong>
                <span>{annualVisits}</span>
              </div>
            )}
            <div>
              <strong>طريقة الدفع</strong>
              <span>{paymentMethod.trim() || "…………"}</span>
            </div>
          </div>

          <table className="maintenance-items-table">
            <thead>
              <tr>
                <th className="col-no">#</th>
                <th className="col-code">رمز المادة</th>
                <th className="col-name">اسم المنتج / الخدمة</th>
                <th className="col-lot">الرقم التشغيلي Lot/SN</th>
                <th className="col-qty">الكمية</th>
                <th className="col-unit">الوحدة</th>
              </tr>
            </thead>
            <tbody>
              {Array.from({ length: printRows }, (_, index) => {
                const item = filledItems[index];
                return (
                  <tr key={index}>
                    <td className="col-no">{index + 1}</td>
                    <td className="col-code">{item?.code || "\u00a0"}</td>
                    <td className="col-name">{item?.name || "\u00a0"}</td>
                    <td className="col-lot">{item?.lot || "\u00a0"}</td>
                    <td className="col-qty">{item?.quantity || "\u00a0"}</td>
                    <td className="col-unit">{item?.unit || "\u00a0"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>

          <footer className="maintenance-signoff">
            <div className="maintenance-sign-block">
              <div className="maintenance-sign-art">
                <OptionalImage alt="" className="maintenance-stamp" src="/templates/delivery-receipt/stamp.png" />
              </div>
              <strong>توقيع الشركة</strong>
              <span>({MADMAK_IDENTITY.nameAr})</span>
            </div>
          </footer>
          <footer className="maintenance-footer">
            <p>{MADMAK_IDENTITY.nameAr} — {MADMAK_IDENTITY.address}</p>
            <p>
              السجل التجاري: {MADMAK_IDENTITY.commercialRegistration} • الرقم الضريبي: {MADMAK_IDENTITY.taxNumber} • الهاتف{" "}
              {MADMAK_IDENTITY.phone} • {MADMAK_IDENTITY.email}
            </p>
          </footer>
        </article>
      </div>

      <section className="maintenance-items-wrap" aria-label="بنود العقد">
        <div className="delivery-items-head">
          <div>
            <strong>البنود</strong>
            <span className="delivery-items-count"> {filledItems.length} بند</span>
          </div>
          <button className="button button-primary delivery-add-item" onClick={addItem} type="button">
            ＋ إضافة بند
          </button>
        </div>

        <div className="maintenance-item-labels" aria-hidden="true">
          <span />
          <span>رمز المادة</span>
          <span>اسم المنتج / الخدمة</span>
          <span>الرقم التشغيلي Lot/SN</span>
          <span>الكمية</span>
          <span>الوحدة</span>
          <span />
        </div>

        {items.map((item, index) => (
          <div className="maintenance-item-card" key={item.key}>
            <span className="delivery-item-index">{index + 1}</span>
            <input aria-label={`رمز المادة ${index + 1}`} maxLength={200} onChange={(event) => updateItem(item.key, { code: event.target.value })} value={item.code} />
            <input aria-label={`اسم المنتج ${index + 1}`} maxLength={200} onChange={(event) => updateItem(item.key, { name: event.target.value })} value={item.name} />
            <input aria-label={`الرقم التشغيلي ${index + 1}`} maxLength={200} onChange={(event) => updateItem(item.key, { lot: event.target.value })} value={item.lot} />
            <input aria-label={`الكمية ${index + 1}`} maxLength={200} onChange={(event) => updateItem(item.key, { quantity: event.target.value })} value={item.quantity} />
            <input aria-label={`الوحدة ${index + 1}`} maxLength={200} onChange={(event) => updateItem(item.key, { unit: event.target.value })} value={item.unit} />
            <button
              aria-label={`حذف البند ${index + 1}`}
              className="delivery-remove-item"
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
    </>
  );
}
