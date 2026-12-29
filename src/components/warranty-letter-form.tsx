"use client";

import { useState } from "react";
import { OptionalImage } from "@/components/optional-image";
import { saveWarrantyLetter, updateWarrantyLetter, type WarrantyDeviceInput } from "@/app/templates/warranty-letter/actions";
import { archiveTemplatePdf } from "@/lib/templates/archive-files";
import { downloadTemplatePdf, printTemplateFrame } from "@/lib/templates/print-frame";
import { findTemplateCustomer, type TemplateCustomer } from "@/lib/templates/customer-list";
import { TemplateCustomerField } from "@/components/template-customer-field";

type Company = {
  nameAr: string;
  nameEn: string;
  crAr: string;
  taxAr: string;
  phone: string;
  logoUrl: string | null;
  signatoryDefault: string;
};

type Device = WarrantyDeviceInput & { key: number };

export type WarrantyLetterRecord = {
  id: string;
  customerName: string;
  invoiceNumber: string;
  invoiceDate: string;
  issueDate: string;
  devices: WarrantyDeviceInput[];
  warrantyYears: string;
  maintenanceYears: string;
  signatoryName: string;
};

export function WarrantyLetterForm({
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
  record?: WarrantyLetterRecord;
}) {
  const [customerName, setCustomerName] = useState(record?.customerName ?? "");
  const [invoiceNumber, setInvoiceNumber] = useState(record?.invoiceNumber ?? "");
  const [invoiceDate, setInvoiceDate] = useState(record?.invoiceDate ?? initialDate);
  const [issueDate, setIssueDate] = useState(record?.issueDate ?? initialDate);
  const initialDevices: Device[] = record?.devices.length
    ? record.devices.map((device, index) => ({ key: index + 1, ...device }))
    : [{ key: 1, name: "", serial: "" }];
  const [devices, setDevices] = useState<Device[]>(initialDevices);
  const [nextKey, setNextKey] = useState(initialDevices.length + 1);
  const [warrantyYears, setWarrantyYears] = useState(record?.warrantyYears ?? "2");
  // مدة الصيانة الدورية أُزيلت من النموذج؛ القيمة المحفوظة تبقى كما هي في قاعدة البيانات
  const [maintenanceYears] = useState(record?.maintenanceYears ?? "2");
  const [signatory, setSignatory] = useState(record?.signatoryName ?? company.signatoryDefault);
  const [pending, setPending] = useState(false);
  const [archiving, setArchiving] = useState(false);
  // بعد أول حفظ لمستند جديد نتذكر رقمه، فيصير الحفظ التالي تعديلًا لا نسخة مكررة
  const [savedId, setSavedId] = useState<string | null>(null);
  const activeId = record?.id ?? savedId;
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const filledDevices = devices.filter((device) => device.name.trim() || device.serial.trim());
  const devicesValid = filledDevices.length > 0 && filledDevices.every((device) => device.name.trim().length >= 2 && device.serial.trim());
  const ready = customerName.trim().length >= 2 && Boolean(findTemplateCustomer(customers, customerName)) && invoiceNumber.trim() && devicesValid && signatory.trim().length >= 2;
  const logoSrc = company.logoUrl && /^https?:\/\//.test(company.logoUrl) ? company.logoUrl : "/templates/delivery-receipt/logo.png";

  function updateDevice(key: number, patch: Partial<WarrantyDeviceInput>) {
    setDevices((current) => current.map((device) => (device.key === key ? { ...device, ...patch } : device)));
  }

  function removeDevice(key: number) {
    setDevices((current) => (current.length > 1 ? current.filter((device) => device.key !== key) : current));
  }

  function addDevice() {
    setDevices((current) => [...current, { key: nextKey, name: "", serial: "" }]);
    setNextKey((value) => value + 1);
  }

  async function handleSave() {
    setError("");
    setNotice("");
    setPending(true);
    const input = {
      customerName,
      invoiceNumber,
      invoiceDate,
      issueDate,
      devices: filledDevices.map(({ name, serial }) => ({ name, serial })),
      warrantyYears,
      maintenanceYears,
      signatoryName: signatory,
    };
    let documentId: string;
    if (activeId) {
      const result = await updateWarrantyLetter(activeId, input);
      if ("error" in result) {
        setPending(false);
        setError(result.error);
        return;
      }
      documentId = activeId;
    } else {
      const result = await saveWarrantyLetter(input);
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
    setNotice("تم حفظ الخطاب. جارٍ حفظ نسخة PDF في الأرشيف…");
    setTimeout(async () => {
      try {
        const archived = await archiveTemplatePdf({
          organizationId,
          documentType: "warranty_letter",
          documentId,
          sheetSelector: ".warranty-print-root",
        });
        if (archived.error) {
          setError(archived.error);
          setNotice("");
        } else {
          setNotice(`تم حفظ الخطاب ونسخة PDF في أرشيف النماذج (نسخة ${archived.revision}).`);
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
    printTemplateFrame(".warranty-print-root");
  }

  async function handleDownload() {
    setError("");
    const message = await downloadTemplatePdf(".warranty-print-root", `خطاب-ضمان-${invoiceNumber.trim() || "بدون-رقم"}.pdf`);
    if (message) setError(message);
  }

  return (
    <>
      <div className="receipt-layout warranty-layout">
        <section className="receipt-form-card" aria-label="بيانات خطاب الضمان">
          <TemplateCustomerField customers={customers} label="اسم الشركة أو العميل" onChange={(name) => setCustomerName(name)} value={customerName} />
          <label>
            رقم الفاتورة
            <input maxLength={60} onChange={(event) => setInvoiceNumber(event.target.value)} required value={invoiceNumber} />
          </label>
          <label>
            تاريخ الفاتورة
            <input onChange={(event) => setInvoiceDate(event.target.value)} required type="date" value={invoiceDate} />
          </label>
          <label>
            مدة الضمان
            <select onChange={(event) => setWarrantyYears(event.target.value)} value={warrantyYears}>
              {Array.from({ length: 10 }, (_, index) => String(index + 1)).map((value) => (
                <option key={value} value={value}>{yearsLabel(Number(value))}</option>
              ))}
            </select>
          </label>
          <label>
            تاريخ الخطاب
            <input onChange={(event) => setIssueDate(event.target.value)} required type="date" value={issueDate} />
          </label>
          <label>
            اسم المسؤول الذي يوقّع
            <input maxLength={120} onChange={(event) => setSignatory(event.target.value)} value={signatory} />
          </label>

          {error && <p className="assistant-error" role="alert">{error}</p>}
          {notice && <p className="muted" role="status">{notice}</p>}
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button className="button button-primary" disabled={!canCreate || pending || archiving || !ready || !invoiceDate || !issueDate} onClick={handleSave} type="button">
              {pending ? "جارٍ الحفظ…" : archiving ? "جارٍ حفظ PDF…" : activeId ? "حفظ التعديل" : "حفظ"}
            </button>
            <button className="button" disabled={pending || !ready || !invoiceDate || !issueDate} onClick={handlePrint} type="button">
              طباعة
            </button>
            <button className="button" disabled={pending || !ready || !invoiceDate || !issueDate} onClick={handleDownload} type="button">
              تنزيل PDF
            </button>
          </div>
          {!canCreate && <p className="muted">ليس لديك صلاحية إصدار المستندات.</p>}
          {!devicesValid && <p className="muted">كل جهاز يحتاج اسمًا ورقمًا تسلسليًا.</p>}
        </section>

        <article className="warranty-sheet warranty-print-root" aria-label="معاينة خطاب الضمان">
          <header className="delivery-letterhead">
            <div className="delivery-brand">
              <OptionalImage alt={company.nameAr} src={logoSrc} />
            </div>
            <div className="delivery-company">
              <strong>{company.nameAr}</strong>
              <span className="delivery-en">{company.nameEn}</span>
            </div>
          </header>
          <p className="delivery-meta">
            {[
              company.crAr && `سجل تجاري رقم : ${company.crAr}`,
              company.taxAr && `رقم ضريبي : ${company.taxAr}`,
              company.phone && `جوال : ${company.phone}`,
            ].filter(Boolean).join(" - ")}
          </p>

          <p className="warranty-date">التاريخ: {formatArabicDate(issueDate)}</p>

          <div className="warranty-greeting">
            <p><b>السادة / {customerName || "……………………"} المحترمين</b></p>
            <p>السلام عليكم ورحمة الله وبركاته،،</p>
          </div>

          <h1 className="warranty-subject">الموضوع: خطاب ضمان لأجهزة طبية</h1>

          <div className="warranty-body">
            <p>
              إشارةً إلى الفاتورة رقم ({invoiceNumber || "……"}) بتاريخ {formatArabicDate(invoiceDate)}، والخاصة بتوريد الأجهزة
              الموضحة في الجدول أدناه لشركتكم، نفيدكم بأننا نقدم لكم ضمانًا شاملًا لمدة {durationPhrase(Number(warrantyYears))} على
              الأجهزة، وذلك اعتبارًا من تاريخ التوريد.
            </p>
          </div>

          <table className="warranty-devices-table">
            <thead>
              <tr>
                <th className="col-no">م</th>
                <th className="col-device">الجهاز</th>
                <th className="col-serial">الرقم التسلسلي</th>
              </tr>
            </thead>
            <tbody>
              {filledDevices.length === 0 ? (
                <tr>
                  <td className="col-no">1</td>
                  <td className="col-device">……………</td>
                  <td className="col-serial">……………</td>
                </tr>
              ) : (
                filledDevices.map((device, index) => (
                  <tr key={device.key}>
                    <td className="col-no">{index + 1}</td>
                    <td className="col-device">{device.name}</td>
                    <td className="col-serial">{device.serial}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>

          <div className="warranty-body">
            <p>
              ويشمل الضمان العيوب والأعطال الناتجة عن عيوب التصنيع، ولا يشمل الأضرار الناتجة عن سوء الاستخدام أو الاستخدام غير المطابق
              لتعليمات التشغيل، كما لا يشمل الملحقات والأجزاء الاستهلاكية والاكسسوارات.
            </p>
            <p>
              كما نلتزم بتقديم خدمات الصيانة اللازمة للأجهزة الطبية المباعة من قبلنا، بما في ذلك الصيانة الطارئة، وذلك وفقًا لشروط الضمان
              وتعليمات الشركة المصنعة.
            </p>
            <p>وتفضلوا بقبول فائق الاحترام والتقدير،،</p>
          </div>

          <footer className="warranty-signoff">
            <div className="delivery-signoff-block">
              <strong>{company.nameAr}</strong>
              {company.crAr && <span>السجل التجاري: {company.crAr}</span>}
              <span>الاسم: {signatory}</span>
              <div className="delivery-signoff-art">
                <OptionalImage alt="توقيع" className="delivery-signature" src="/templates/delivery-receipt/signature.png" />
                <OptionalImage alt="" className="delivery-stamp" src="/templates/delivery-receipt/stamp.png" />
              </div>
            </div>
          </footer>
        </article>
      </div>

      <section className="warranty-devices-wrap warranty-devices-edit" aria-label="الأجهزة في الخطاب">
        <div className="delivery-items-head">
          <div>
            <strong>الأجهزة</strong>
            <span className="delivery-items-count"> {filledDevices.length} جهاز</span>
          </div>
          <button className="button button-primary delivery-add-item" onClick={addDevice} type="button">
            ＋ إضافة جهاز
          </button>
        </div>

        <div className="warranty-device-labels" aria-hidden="true">
          <span />
          <span>اسم الجهاز</span>
          <span>الرقم التسلسلي</span>
          <span />
        </div>

        {devices.map((device, index) => (
          <div className="warranty-device-card" key={device.key}>
            <span className="delivery-item-index">{index + 1}</span>
            <input
              aria-label={`اسم الجهاز ${index + 1}`}
              maxLength={200}
              onChange={(event) => updateDevice(device.key, { name: event.target.value })}
              placeholder="مثال: جهاز محمول تخطيط القلب"
              value={device.name}
            />
            <input
              aria-label={`الرقم التسلسلي للجهاز ${index + 1}`}
              maxLength={80}
              onChange={(event) => updateDevice(device.key, { serial: event.target.value })}
              placeholder="مثال: S12025C10559E00"
              value={device.serial}
            />
            <button
              aria-label={`حذف الجهاز ${index + 1}`}
              className="delivery-remove-item"
              disabled={devices.length === 1}
              onClick={() => removeDevice(device.key)}
              title={devices.length === 1 ? "لا يمكن حذف آخر جهاز" : "حذف هذا الجهاز"}
              type="button"
            >
              حذف
            </button>
          </div>
        ))}

        <button className="button delivery-add-item delivery-add-bottom" onClick={addDevice} type="button">
          ＋ إضافة جهاز آخر
        </button>
      </section>
    </>
  );
}

const arabicMonths = ["يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو", "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"];

function formatArabicDate(value: string) {
  const [year, month, day] = value.split("-");
  if (!year || !month || !day) return "……………";
  return `${day} ${arabicMonths[Number(month) - 1]} ${year} م`;
}

const arabicNumbers: Record<number, string> = {
  3: "ثلاث",
  4: "أربع",
  5: "خمس",
  6: "ست",
  7: "سبع",
  8: "ثماني",
  9: "تسع",
  10: "عشر",
};

function yearsLabel(years: number) {
  if (years === 1) return "سنة";
  if (years === 2) return "سنتان";
  return `${years} سنوات`;
}

// صياغة المدة داخل النص: "لمدة سنتين"، "كل سنتين"، "لمدة ثلاث سنوات".
function durationPhrase(years: number) {
  if (years === 1) return "سنة";
  if (years === 2) return "سنتين";
  return `${arabicNumbers[years] ?? years} سنوات`;
}
