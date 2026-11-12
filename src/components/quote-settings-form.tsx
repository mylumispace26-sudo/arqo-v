"use client";

import { useActionState } from "react";
import Link from "next/link";
import { saveQuoteSettings, type FormState } from "@/app/actions";
import { DEFAULT_QUOTE_TERMS } from "@/lib/quotes/default-terms";

const initialState: FormState = {};

type Settings = {
  number_prefix: string;
  number_padding: number;
  currency_code: string;
  default_tax_rate: string | number | null;
  default_terms: string | null;
  company_email: string | null;
  company_phone: string | null;
  company_address: string | null;
  logo_url: string | null;
  brand_color: string;
  show_sku: boolean;
  show_discount: boolean;
  show_tax: boolean;
  footer: string | null;
  company_name_en: string | null;
  letterhead: Record<string, string> | null;
};

export function QuoteSettingsForm({
  settings,
  canManage,
  company,
}: {
  settings: Settings;
  canManage: boolean;
  company: {
    name: string;
    contact_email: string | null;
    contact_phone: string | null;
    address: string | null;
    logo_url: string | null;
  };
}) {
  const letterhead: Record<string, string> = settings.letterhead ?? {};
  const [state, action, pending] = useActionState(saveQuoteSettings, initialState);

  return (
    <form action={action} className="quote-settings-form">
      {!canManage && (
        <p className="quote-settings-readonly">
          يمكنك الاطلاع على الإعدادات. تعديلها متاح لمالك الشركة أو المدير فقط.
        </p>
      )}
      <fieldset disabled={!canManage || pending}>
        <section className="quote-editor-section">
          <div className="quote-section-heading">
            <span>1</span>
            <div><h3>الترقيم والحساب</h3><p>تُخصص الأرقام وضريبة العرض لهذا الملف.</p></div>
          </div>
          <div className="quote-form-grid">
            <label>بادئة رقم العرض<input maxLength={12} name="number_prefix" required defaultValue={settings.number_prefix} /></label>
            <label>خانات التسلسل<input max={12} min={1} name="number_padding" required type="number" defaultValue={settings.number_padding} /></label>
            <label>الضريبة الافتراضية %<input inputMode="decimal" max="100" min="0" name="default_tax_rate" defaultValue={settings.default_tax_rate ?? ""} /></label>
          </div>
        </section>

        <section className="quote-editor-section">
          <div className="quote-section-heading">
            <span>2</span>
            <div><h3>بيانات الشركة</h3><p>تُحفظ من ملف الشركة داخل نسخة العرض وقت إنشائه.</p></div>
          </div>
          <div className="quote-company-summary">
            <div>
              <strong>{company.name}</strong>
              <span>{company.contact_email || "لم يضف بريدًا للشركة"}</span>
              <span>{company.contact_phone || "لم يضف رقم تواصل"}</span>
              <span>{company.address || "لم يضف عنوانًا"}</span>
            </div>
            {company.logo_url && (
              <span
                aria-label="شعار الشركة"
                className="quote-company-logo-preview"
                role="img"
                style={{ backgroundImage: `url("${company.logo_url}")` }}
              />
            )}
            <Link href="/company">تعديل بيانات الشركة</Link>
          </div>
          <label>لون الهوية<input className="quote-color-input" name="brand_color" type="color" defaultValue={settings.brand_color} /></label>
        </section>

        <section className="quote-editor-section">
          <div className="quote-section-heading">
            <span>3</span>
            <div><h3>شكل المستند</h3><p>اختر المعلومات التي تظهر في عرض السعر.</p></div>
          </div>
          <div className="quote-settings-toggles">
            <label><input defaultChecked={settings.show_sku} name="show_sku" type="checkbox" /> إظهار رمز SKU</label>
            <label><input defaultChecked={settings.show_discount} name="show_discount" type="checkbox" /> إظهار الخصم</label>
            <label><input defaultChecked={settings.show_tax} name="show_tax" type="checkbox" /> إظهار الضريبة</label>
          </div>
          <label className="quote-setting-wide quote-settings-terms">الشروط الافتراضية<textarea maxLength={10000} name="default_terms" placeholder={DEFAULT_QUOTE_TERMS} rows={4} defaultValue={settings.default_terms ?? ""} /></label>
          <label className="quote-setting-wide quote-settings-terms">تذييل المستند<textarea maxLength={1000} name="footer" rows={2} defaultValue={settings.footer ?? ""} /></label>
        </section>
        <section className="quote-settings-section">
          <div className="quote-settings-heading">
            <span>4</span>
            <div><h3>ترويسة عرض السعر</h3><p>تظهر في أعلى كل عرض: العربية على اليمين، والإنجليزية على اليسار. البيانات البنكية تُدار من ملفك الشخصي.</p></div>
          </div>
          <label>الاسم بالعربية<input maxLength={300} name="letterhead_name_ar" defaultValue={letterhead.name_ar ?? ""} /></label>
          <label>السجل التجاري<input maxLength={300} name="letterhead_cr_ar" defaultValue={letterhead.cr_ar ?? ""} /></label>
          <label>الرقم الضريبي<input maxLength={300} name="letterhead_tax_ar" defaultValue={letterhead.tax_ar ?? ""} /></label>
          <label>العنوان بالعربية<input maxLength={300} name="letterhead_address_ar" defaultValue={letterhead.address_ar ?? ""} /></label>
          <label>Company name (English)<input maxLength={300} name="letterhead_name_en" dir="ltr" defaultValue={letterhead.name_en ?? ""} /></label>
          <label>CR number (English)<input maxLength={300} name="letterhead_cr_en" dir="ltr" defaultValue={letterhead.cr_en ?? ""} /></label>
          <label>Tax No (English)<input maxLength={300} name="letterhead_tax_en" dir="ltr" defaultValue={letterhead.tax_en ?? ""} /></label>
          <label>Address (English)<input maxLength={300} name="letterhead_address_en" dir="ltr" defaultValue={letterhead.address_en ?? ""} /></label>
        </section>
      </fieldset>
      {state.error && <p className="quote-form-error" role="alert">{state.error}</p>}
      {state.success && <p className="quote-form-success" role="status">{state.success}</p>}
      <div className="quote-editor-actions">
        <button className="button button-primary" disabled={!canManage || pending} type="submit">
          {pending ? "جارٍ الحفظ…" : "حفظ الإعدادات"}
        </button>
      </div>
    </form>
  );
}
