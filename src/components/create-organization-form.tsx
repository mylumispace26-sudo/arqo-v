"use client";

import { useActionState, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  createOrganization,
  updateOrganizationProfile,
  type FormState,
} from "@/app/actions";
import { createClient } from "@/lib/supabase/client";

const initialState: FormState = {};

export type CompanyProfileData = {
  id?: string;
  name: string;
  trade_name: string | null;
  logo_url: string | null;
  business_type: string | null;
  business_description: string | null;
  country: string | null;
  city: string | null;
  address: string | null;
  contact_phone: string | null;
  contact_email: string | null;
  website: string | null;
  tax_number: string | null;
  commercial_registration: string | null;
  national_address: string | null;
  currency_code: string;
  document_language: string;
  timezone: string;
};

export function CreateOrganizationForm({
  company,
  canManage = true,
}: {
  company?: CompanyProfileData;
  canManage?: boolean;
}) {
  const router = useRouter();
  const isEditing = Boolean(company);
  const action = isEditing ? updateOrganizationProfile : createOrganization;
  const [state, formAction, pending] = useActionState(action, initialState);
  const [logoUrl, setLogoUrl] = useState(company?.logo_url ?? "");
  const [uploadError, setUploadError] = useState("");
  const [uploading, setUploading] = useState(false);

  useEffect(() => {
    if (state.success) router.refresh();
  }, [router, state.success]);

  async function uploadLogo(file: File | undefined) {
    setUploadError("");
    if (!file || !company?.id) return;
    if (
      !["image/jpeg", "image/png", "image/webp"].includes(file.type) ||
      file.size > 5 * 1024 * 1024
    ) {
      setUploadError("اختر صورة PNG أو JPG أو WebP بحجم لا يتجاوز 5 ميغابايت.");
      return;
    }

    setUploading(true);
    const supabase = createClient();
    const { data: userData, error: userError } = await supabase.auth.getUser();
    if (userError || !userData.user) {
      setUploading(false);
      setUploadError("انتهت الجلسة. سجّل الدخول مجددًا ثم حاول.");
      return;
    }

    const logoPath = `${company.id}/logo-${crypto.randomUUID()}`;
    const { error } = await supabase.storage
      .from("company-logos")
      .upload(logoPath, file, {
        cacheControl: "3600",
        contentType: file.type,
      });
    setUploading(false);
    if (error) {
      setUploadError(`تعذر رفع الشعار: ${error.message}`);
      return;
    }

    const { data } = supabase.storage
      .from("company-logos")
      .getPublicUrl(logoPath);
    setLogoUrl(data.publicUrl);
  }

  return (
    <form action={formAction} className="company-profile-form">
      {company && (
        <div className="company-logo-editor">
          <span
            aria-label={logoUrl ? "شعار الشركة" : "لا يوجد شعار"}
            className="company-logo-preview"
            role="img"
            style={logoUrl ? { backgroundImage: `url("${logoUrl}")` } : undefined}
          >
            {!logoUrl && company.name.slice(0, 1)}
          </span>
          <label className="button button-muted company-logo-upload">
            {uploading ? "جارٍ رفع الشعار..." : "رفع شعار الشركة"}
            <input
              accept="image/png,image/jpeg,image/webp"
              disabled={!canManage || uploading || pending}
              onChange={(event) => uploadLogo(event.currentTarget.files?.[0])}
              type="file"
            />
          </label>
          <input name="logo_url" type="hidden" value={logoUrl} />
          <p className="muted">PNG أو JPG أو WebP، بحد أقصى 5 ميغابايت.</p>
        </div>
      )}

      <fieldset disabled={!canManage || pending || uploading}>
        <section className="company-form-section">
          <h3>المعلومات الأساسية</h3>
          <div className="company-form-grid">
            <label>
              اسم الشركة <span>*</span>
              <input
                autoComplete="organization"
                defaultValue={company?.name ?? ""}
                maxLength={120}
                name="name"
                required
              />
            </label>
            <label>
              الاسم التجاري
              <input
                defaultValue={company?.trade_name ?? ""}
                maxLength={160}
                name="trade_name"
              />
            </label>
            <label>
              نوع النشاط
              <input
                defaultValue={company?.business_type ?? ""}
                maxLength={120}
                name="business_type"
              />
            </label>
            <label className="company-field-wide">
              وصف النشاط
              <textarea
                defaultValue={company?.business_description ?? ""}
                maxLength={2000}
                name="business_description"
                rows={3}
              />
            </label>
          </div>
        </section>

        <section className="company-form-section">
          <h3>العنوان والتواصل</h3>
          <div className="company-form-grid">
            <label>
              الدولة
              <input
                autoComplete="country-name"
                defaultValue={company?.country ?? ""}
                maxLength={100}
                name="country"
              />
            </label>
            <label>
              المدينة
              <input
                autoComplete="address-level2"
                defaultValue={company?.city ?? ""}
                maxLength={100}
                name="city"
              />
            </label>
            <label className="company-field-wide">
              العنوان
              <textarea
                autoComplete="street-address"
                defaultValue={company?.address ?? ""}
                maxLength={1000}
                name="address"
                rows={2}
              />
            </label>
            <label>
              رقم التواصل
              <input
                autoComplete="tel"
                defaultValue={company?.contact_phone ?? ""}
                maxLength={40}
                name="contact_phone"
                type="tel"
              />
            </label>
            <label>
              بريد الشركة
              <input
                autoComplete="email"
                defaultValue={company?.contact_email ?? ""}
                maxLength={320}
                name="contact_email"
                type="email"
              />
            </label>
            <label className="company-field-wide">
              الموقع الإلكتروني (HTTPS)
              <input
                defaultValue={company?.website ?? ""}
                maxLength={2048}
                name="website"
                placeholder="https://example.com"
                type="url"
              />
            </label>
          </div>
        </section>

        <section className="company-form-section">
          <h3>البيانات التجارية والتفضيلات</h3>
          <div className="company-form-grid">
            <label>
              الرقم الضريبي
              <input
                defaultValue={company?.tax_number ?? ""}
                maxLength={80}
                name="tax_number"
              />
            </label>
            <label>
              رقم السجل التجاري
              <input
                defaultValue={company?.commercial_registration ?? ""}
                maxLength={80}
                name="commercial_registration"
              />
            </label>
            <label>
              العنوان الوطني
              <input
                defaultValue={company?.national_address ?? ""}
                maxLength={200}
                name="national_address"
              />
            </label>
            <label>
              العملة الأساسية
              <select
                defaultValue={company?.currency_code ?? "SAR"}
                name="currency_code"
              >
                <option value="SAR">ريال سعودي (SAR)</option>
                <option value="AED">درهم إماراتي (AED)</option>
                <option value="BHD">دينار بحريني (BHD)</option>
                <option value="KWD">دينار كويتي (KWD)</option>
                <option value="OMR">ريال عماني (OMR)</option>
                <option value="QAR">ريال قطري (QAR)</option>
                <option value="USD">دولار أمريكي (USD)</option>
              </select>
            </label>
            <label>
              لغة المستندات
              <select
                defaultValue={company?.document_language ?? "ar"}
                name="document_language"
              >
                <option value="ar">العربية</option>
                <option value="en">English</option>
              </select>
            </label>
            <label>
              المنطقة الزمنية
              <select
                defaultValue={company?.timezone ?? "Asia/Riyadh"}
                name="timezone"
              >
                <option value="Asia/Riyadh">السعودية (Asia/Riyadh)</option>
                <option value="Asia/Dubai">الإمارات (Asia/Dubai)</option>
                <option value="Asia/Kuwait">الكويت (Asia/Kuwait)</option>
                <option value="Asia/Qatar">قطر (Asia/Qatar)</option>
                <option value="Asia/Bahrain">البحرين (Asia/Bahrain)</option>
                <option value="Asia/Muscat">عُمان (Asia/Muscat)</option>
                <option value="UTC">UTC</option>
              </select>
            </label>
          </div>
        </section>
      </fieldset>

      {uploadError && (
        <p className="form-message error" role="alert">
          {uploadError}
        </p>
      )}
      {state.error && (
        <p className="form-message error" role="alert">
          {state.error}
        </p>
      )}
      {state.success && (
        <p className="form-message success" role="status">
          {state.success}
        </p>
      )}
      {canManage && (
        <button
          className="button button-primary"
          disabled={pending || uploading}
          type="submit"
        >
          {pending
            ? "جارٍ الحفظ..."
            : isEditing
              ? "حفظ بيانات الشركة"
              : "حفظ ومتابعة"}
        </button>
      )}
    </form>
  );
}
