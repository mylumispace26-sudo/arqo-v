import Link from "next/link";
import Image from "next/image";
import type { CSSProperties } from "react";
import { notFound } from "next/navigation";
import { QuoteRowActions } from "@/components/quote-row-actions";
import { QuoteExportActions } from "@/components/quote-export-actions";
import { QuoteWorkspace } from "@/components/quote-workspace";
import { getQuoteWorkspace, isQuotesSchemaMissing } from "@/lib/quotes/server";
import { quoteStatusLabels, quoteStatusLabelsEn } from "@/lib/quotes/status";
import { amountInWords } from "@/lib/quotes/amount-words";
import { arabicDays, daysBetween } from "@/lib/quotes/validity";

export const instant = false;

type QuoteDocument = {
  id: string;
  quote_number: string;
  status: string;
  document_language: "ar" | "en";
  issue_date: string;
  expiry_date: string | null;
  delivery_days: number | null;
  customer_snapshot: {
    name?: string;
    email?: string | null;
    phone?: string | null;
    tax_number?: string | null;
    address?: string | null;
    contact_person?: string | null;
  };
  company_snapshot: {
    name?: string;
    name_en?: string | null;
    email?: string | null;
    phone?: string | null;
    address?: string | null;
    city?: string | null;
    country?: string | null;
    national_address?: string | null;
    tax_number?: string | null;
    commercial_registration?: string | null;
    logo_url?: string | null;
    brand_color?: string;
    show_sku?: boolean;
    show_discount?: boolean;
    show_tax?: boolean;
    footer?: string | null;
    letterhead?: Record<string, string | undefined> | null;
    signatory?: {
      name?: string | null;
      bank_name?: string | null;
      bank_account_name?: string | null;
      bank_account_number?: string | null;
      bank_iban?: string | null;
    };
  };
  title: string;
  notes: string | null;
  terms: string | null;
  currency_code: string;
  subtotal: string | number;
  discount_total: string | number;
  taxable_total: string | number;
  tax_total: string | number;
  grand_total: string | number;
  archived_at: string | null;
  archive_reason: string | null;
};


type QuoteEvent = {
  id: string;
  event_type: string;
  details: Record<string, string | number | null>;
  created_at: string;
};

const arabicStatusLabels = quoteStatusLabels;
const englishStatusLabels = quoteStatusLabelsEn;

export default async function QuoteDetailsPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ skipped?: string }>;
}) {
  const { id } = await params;
  const skippedImages = ((await searchParams).skipped ?? "").split("|").filter(Boolean);
  if (!isUuid(id)) notFound();
  const context = await getQuoteWorkspace();
  const { data: quote, error: quoteError } = await context.supabase
    .from("quotes")
    .select(
      "id, quote_number, status, issue_date, expiry_date, delivery_days, document_language, customer_snapshot, company_snapshot, title, notes, terms, currency_code, subtotal, discount_total, taxable_total, tax_total, grand_total, archived_at, archive_reason",
    )
    .eq("id", id)
    .eq("organization_id", context.organizationId)
    .maybeSingle();

  if (quoteError && !isQuotesSchemaMissing(quoteError)) {
    throw new Error(`تعذر تحميل عرض السعر: ${quoteError.message}`);
  }
  if (quoteError) {
    return (
      <main className="quote-setup-message">
        <h1>قاعدة بيانات عروض الأسعار غير مهيأة</h1>
        <p>طبّق ترحيل عروض الأسعار في قاعدة التطوير أولًا، ثم أعد المحاولة.</p>
        <Link className="button button-primary" href="/quotes">العودة للعروض</Link>
      </main>
    );
  }
  if (!quote) notFound();

  const { data: items, error: itemsError } = await context.supabase
    .from("quote_items")
    .select(
      "id, position, name_snapshot, description_snapshot, sku_snapshot, unit_snapshot, quantity, unit_price, discount_type, discount_value, tax_rate, subtotal, discount_amount, tax_amount, total_amount, image_path",
    )
    .eq("quote_id", id)
    .eq("organization_id", context.organizationId)
    .order("position", { ascending: true });
  if (itemsError) throw new Error(`تعذر تحميل بنود العرض: ${itemsError.message}`);
  // صور البنود تُقرأ من الصورة المحفوظة في البند وقت إنشاء العرض، وتُعرض بروابط موقّتة.
  const imagePaths = (items ?? [])
    .map((item) => item.image_path as string | null)
    .filter((path): path is string => Boolean(path));
  const { data: signedImages, error: signedImagesError } = imagePaths.length
    ? await context.supabase.storage.from("quote-item-images").createSignedUrls(imagePaths, 3600)
    : { data: [], error: null };
  if (signedImagesError) {
    throw new Error(`تعذر تحميل صور بنود العرض: ${signedImagesError.message}`);
  }
  const imageUrlByPath = new Map(
    (signedImages ?? []).flatMap((image) =>
      image.path && image.signedUrl ? [[image.path, image.signedUrl] as const] : [],
    ),
  );
  const documentItems = (items ?? []).map((item) => ({
    ...item,
    image_url: item.image_path ? imageUrlByPath.get(item.image_path as string) ?? null : null,
  }));
  const { data: events, error: eventsError } = await context.supabase
    .from("quote_events")
    .select("id, event_type, details, created_at")
    .eq("quote_id", id)
    .eq("organization_id", context.organizationId)
    .order("created_at", { ascending: false })
    .limit(50);
  if (eventsError) throw new Error(`تعذر تحميل سجل العرض: ${eventsError.message}`);

  const document = quote as QuoteDocument;
  const isEnglish = document.document_language === "en";
  const labels = isEnglish ? englishStatusLabels : arabicStatusLabels;
  const text = isEnglish
    ? {
        quote: "Quotation",
        issueDate: "Issue date",
        validUntil: "Valid until",
        noExpiry: "No expiry",
        from: "From",
        to: "To",
        sku: "SKU",
        product: "Product / service",
        quantity: "Quantity",
        unitPrice: "Unit price",
        discount: "Discount",
        tax: "Tax",
        total: "Total",
        terms: "Terms & conditions",
        subtotal: "Subtotal before discount",
        discountTotal: "Total discounts",
        taxable: "Taxable amount",
        taxTotal: "Total tax",
        grandTotal: "Grand total",
        signature: "Signature",
        stamp: "Stamp",
      }
    : {
        quote: "عرض سعر",
        issueDate: "تاريخ الإصدار",
        validUntil: "صالح حتى",
        noExpiry: "بدون انتهاء",
        from: "مقدم من",
        to: "مقدم إلى",
        sku: "SKU",
        product: "المنتج / الخدمة",
        quantity: "الكمية",
        unitPrice: "سعر الوحدة",
        discount: "الخصم",
        tax: "الضريبة",
        total: "الإجمالي",
        terms: "الشروط والأحكام",
        subtotal: "المجموع قبل الخصم",
        discountTotal: "إجمالي الخصم",
        taxable: "المجموع الخاضع للضريبة",
        taxTotal: "إجمالي الضريبة",
        grandTotal: "الإجمالي النهائي",
        signature: "التوقيع",
        stamp: "الختم",
      };
  const { data: brandSettings } = await context.supabase
    .from("quote_settings")
    .select("brand_color")
    .eq("organization_id", context.organizationId)
    .maybeSingle();
  const { data: companyBank, error: companyBankError } = await context.supabase
    .from("organizations")
    .select("bank_name, bank_account_name, bank_account_number, bank_iban")
    .eq("id", context.organizationId)
    .maybeSingle();
  if (companyBankError) throw new Error(`تعذر تحميل البيانات البنكية للشركة: ${companyBankError.message}`);
  const savedBrandColor = brandSettings?.brand_color ?? document.company_snapshot?.brand_color ?? "";
  const documentBrandColor = /^#[0-9a-f]{6}$/i.test(savedBrandColor)
    ? savedBrandColor
    : "#157565";
  const companyAddress = [
    document.company_snapshot?.address,
    document.company_snapshot?.city,
    document.company_snapshot?.country,
  ].filter(Boolean).join("، ");
  const status = document.status;
  const signatory = document.company_snapshot?.signatory;
  const snapshotBank = {
    bank_name: signatory?.bank_name ?? null,
    bank_account_name: signatory?.bank_account_name ?? null,
    bank_account_number: signatory?.bank_account_number ?? null,
    bank_iban: signatory?.bank_iban ?? null,
  };
  const snapshotHasBank = Boolean(snapshotBank.bank_name || snapshotBank.bank_iban || snapshotBank.bank_account_number);
  // المسودات تعرض الحساب البنكي الحالي للشركة. العروض المرسلة والمعتمدة تبقى على ما صدرت به،
  // وتعود لحساب الشركة فقط إن صدرت دون بيانات بنكية.
  const bank = status === "draft" || !snapshotHasBank
    ? {
        bank_name: companyBank?.bank_name ?? null,
        bank_account_name: companyBank?.bank_account_name ?? null,
        bank_account_number: companyBank?.bank_account_number ?? null,
        bank_iban: companyBank?.bank_iban ?? null,
      }
    : snapshotBank;
  const hasBankDetails = Boolean(bank.bank_name || bank.bank_iban || bank.bank_account_number);
  const lh: Record<string, string | undefined> = document.company_snapshot?.letterhead ?? {};
  const validityDays = document.expiry_date ? daysBetween(document.issue_date, document.expiry_date) : null;
  const validityLine = validityDays !== null
    ? (isEnglish ? `Quote validity: ${validityDays} day(s)` : `مدة عرض السعر: ${arabicDays(validityDays)}`)
    : null;
  const deliveryLine = document.delivery_days !== null && document.delivery_days !== undefined
    ? (isEnglish ? `Delivery period: ${document.delivery_days} day(s)` : `مدة التوريد: ${arabicDays(document.delivery_days)}`)
    : null;
  const hasDiscount = (items ?? []).some((item) => Number(item.discount_amount) > 0);
  const words = amountInWords(Number(document.grand_total).toFixed(2), isEnglish ? "en" : "ar", document.currency_code);
  const documentStyle = { "--quote-brand": documentBrandColor } as CSSProperties;

  return (
    <QuoteWorkspace
      companyName={context.organizationName}
      displayName={context.displayName}
      email={context.email}
      title={`عرض ${document.quote_number}`}
    >
      <header className="quote-detail-actions">
        <Link className="quote-back-link" href="/quotes">← العودة للعروض</Link>
        <div>
          <QuoteExportActions
            quoteId={id}
            customerEmail={document.customer_snapshot?.email ?? ""}
            customerName={document.customer_snapshot?.name ?? ""}
            customerPhone={document.customer_snapshot?.phone ?? ""}
            quoteNumber={document.quote_number}
          />
          {status === "draft" && <Link className="button" href={`/quotes/${id}/edit`}>تعديل المسودة</Link>}
          <QuoteRowActions compact quoteId={id} status={status} actor={{ role: context.role, permissions: context.permissions }} archived={Boolean(document.archived_at)} expiryDate={document.expiry_date} />
        </div>
      </header>

      {document.archived_at && (
        <p className="form-message" role="status">مؤرشف: {document.archive_reason}</p>
      )}
      {skippedImages.length > 0 && (
        <p className="form-message" role="status">
          صور هذه المنتجات غير متاحة وتم حفظ بنودها بدون صورة: {skippedImages.join("، ")}. أعد رفع الصورة من صفحة المنتج ثم عدّل العرض لإضافتها.
        </p>
      )}
      <article className="qp-document" dir={isEnglish ? "ltr" : "rtl"} style={documentStyle}>
        <header className="qp-letterhead">
          <div className="qp-company">
            <strong>{lh.name_ar ?? document.company_snapshot?.name ?? context.organizationName}</strong>
            {(lh.cr_ar ?? document.company_snapshot?.commercial_registration) && <span>سجل تجاري : {lh.cr_ar ?? document.company_snapshot?.commercial_registration}</span>}
            {(lh.tax_ar ?? document.company_snapshot?.tax_number) && <span>رقم ضريبي : {lh.tax_ar ?? document.company_snapshot?.tax_number}</span>}
            {(lh.address_ar ?? companyAddress) && <span>العنوان : {lh.address_ar ?? companyAddress}</span>}
          </div>
          <div className="qp-logo">
            {document.company_snapshot?.logo_url ? (
              <Image
                alt={`شعار ${document.company_snapshot.name ?? context.organizationName}`}
                height={200}
                src={document.company_snapshot.logo_url}
                unoptimized
                width={200}
              />
            ) : (
              <span className="qp-logo-mark" style={{ backgroundColor: documentBrandColor }}>
                {(document.company_snapshot?.name ?? context.organizationName).slice(0, 1)}
              </span>
            )}
          </div>
          <div className="qp-company qp-company-en" dir="ltr">
            {(lh.name_en ?? document.company_snapshot?.name_en) && <strong>{lh.name_en ?? document.company_snapshot?.name_en}</strong>}
            {lh.cr_en && <span>CR : {lh.cr_en}</span>}
            {lh.tax_en && <span>Tax No : {lh.tax_en}</span>}
            {lh.address_en && <span>Address : {lh.address_en}</span>}
          </div>
        </header>

        <h1 className="qp-title">{isEnglish ? "Quotation" : "عرض أسعار"}</h1>

        <section className="qp-meta">
          <dl className="qp-facts">
            <div><dt>{isEnglish ? "Quote no." : "رقم عرض السعر"}</dt><dd>{document.quote_number}</dd></div>
            <div><dt>{text.issueDate}</dt><dd>{formatDate(document.issue_date, document.document_language)}</dd></div>
            {document.company_snapshot?.phone && <div><dt>{isEnglish ? "Contact" : "رقم التواصل"}</dt><dd>{document.company_snapshot.phone}</dd></div>}
          </dl>
          <dl className="qp-facts qp-customer">
            <div><dt>{isEnglish ? "Customer" : "اسم العميل"}</dt><dd>{document.customer_snapshot?.name ?? "—"}</dd></div>
            <div><dt>{isEnglish ? "Phone" : "رقم الهاتف"}</dt><dd>{document.customer_snapshot?.phone || "—"}</dd></div>
            <div><dt>{isEnglish ? "Contact person" : "اسم المسؤول"}</dt><dd>{document.customer_snapshot?.contact_person || "—"}</dd></div>
            <div><dt>{isEnglish ? "Address" : "العنوان"}</dt><dd>{document.customer_snapshot?.address || "—"}</dd></div>
          </dl>
        </section>

        <table className="qp-items">
          <thead>
            <tr>
              <th className="qp-col-index">#</th>
              <th className="qp-col-product">{text.product}</th>
              <th className="qp-col-qty">{text.quantity}</th>
              <th className="qp-col-price">{isEnglish ? "Unit price" : "الأفرادي"}</th>
              {(document.company_snapshot?.show_discount !== false && hasDiscount) && <th>{text.discount}</th>}
              {document.company_snapshot?.show_tax !== false && <th>{text.tax}</th>}
              <th className="qp-col-total">{text.total}</th>
              <th className="qp-col-image">{isEnglish ? "Photo" : "صور المنتجات"}</th>
            </tr>
          </thead>
          <tbody>
            {documentItems.map((item, index) => (
              <tr key={item.id}>
                <td>{index + 1}</td>
                <td>
                  <strong>{item.name_snapshot}</strong>
                  {item.description_snapshot && <small>{item.description_snapshot}</small>}
                  {document.company_snapshot?.show_sku !== false && item.sku_snapshot && <small>{text.sku}: {item.sku_snapshot}</small>}
                </td>
                <td>{formatQuantity(item.quantity, document.document_language)}</td>
                <td>{formatCurrency(item.unit_price, document.currency_code, document.document_language)}</td>
                {(document.company_snapshot?.show_discount !== false && hasDiscount) && <td>{formatCurrency(item.discount_amount, document.currency_code, document.document_language)}</td>}
                {document.company_snapshot?.show_tax !== false && (
                  <td>{formatCurrency(item.tax_amount, document.currency_code, document.document_language)}</td>
                )}
                <td className="qp-col-total"><strong>{formatCurrency(item.total_amount, document.currency_code, document.document_language)}</strong></td>
                <td className="qp-col-image">
                  {item.image_url ? (
                    <Image alt={item.name_snapshot} height={200} src={item.image_url} unoptimized width={200} />
                  ) : (
                    <span className="qp-no-image" aria-label={isEnglish ? "No image" : "بدون صورة"}>
                      {item.name_snapshot.slice(0, 1)}
                    </span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        <section className="qp-summary">
          <div className="qp-words">
            <span>{isEnglish ? "Total including VAT" : "الإجمالي شامل ضريبة القيمة المضافة"}</span>
            {words ? <strong>{words}</strong> : <strong>{formatCurrency(document.grand_total, document.currency_code, document.document_language)}</strong>}
          </div>
          <dl className="qp-totals">
            <div><dt>{text.subtotal}</dt><dd>{formatCurrency(document.subtotal, document.currency_code, document.document_language)}</dd></div>
            <div><dt>{text.taxable}</dt><dd>{formatCurrency(document.taxable_total, document.currency_code, document.document_language)}</dd></div>
            <div><dt>{text.taxTotal}</dt><dd>{formatCurrency(document.tax_total, document.currency_code, document.document_language)}</dd></div>
            <div className="qp-grand"><dt>{text.grandTotal}</dt><dd>{formatCurrency(document.grand_total, document.currency_code, document.document_language)}</dd></div>
          </dl>
        </section>

        <section className="qp-footer-grid">
          <div className="qp-bank">
            <h3>{isEnglish ? "Bank transfer details" : "البيانات البنكية للتحويل"}</h3>
            {hasBankDetails ? (
              <dl>
                {bank.bank_account_name && <div><dt>{isEnglish ? "Account name" : "اسم الحساب"}</dt><dd>{bank.bank_account_name}</dd></div>}
                {bank.bank_account_number && <div><dt>{isEnglish ? "Account no." : "رقم الحساب"}</dt><dd dir="ltr">{bank.bank_account_number}</dd></div>}
                {bank.bank_iban && <div><dt>{isEnglish ? "IBAN" : "رقم الآيبان"}</dt><dd dir="ltr">{bank.bank_iban}</dd></div>}
                {bank.bank_name && <div><dt>{isEnglish ? "Bank" : "اسم البنك"}</dt><dd>{bank.bank_name}</dd></div>}
              </dl>
            ) : (
              <p className="qp-bank-missing">
                لم تُضف بيانات بنكية للشركة.{" "}
                <Link href="/company">أضفها من ملف الشركة</Link>.
              </p>
            )}
          </div>
          <div className="qp-terms">
            {(document.terms || validityLine || deliveryLine) && (
              <>
                <h3>{text.terms}</h3>
                {[validityLine, deliveryLine, ...(document.terms ?? "").split("\n")].filter((line): line is string => Boolean(line?.trim())).map((line, index) => (
                  <p className={/^\s*(الضمان|warranty)/i.test(line) ? "qp-term-highlight" : undefined} key={index}>{line}</p>
                ))}
              </>
            )}
          </div>
        </section>

        <footer className="qp-signature">
          <div>
            <span>{isEnglish ? "Sales manager" : "مسؤول المبيعات"}</span>
            <i />
            <strong>{signatory?.name ?? context.displayName}</strong>
          </div>
        </footer>
        {document.company_snapshot?.footer && (
          <p className="qp-custom-footer">{document.company_snapshot.footer}</p>
        )}
      </article>
      {document.notes && (
        <aside className="quote-history-panel quote-internal-note">
          <h2>ملاحظات داخلية</h2>
          <p>{document.notes}</p>
        </aside>
      )}
      <section className="quote-history-panel">
        <header><h2>سجل التغييرات</h2><span>آخر {events.length} إجراء</span></header>
        {events.length ? (
          <ol>
            {(events as QuoteEvent[]).map((event) => (
              <li key={event.id}>
                <span className="quote-history-dot" />
                <div>
                  <strong>{eventLabel(event)}</strong>
                  {event.event_type === "status_changed" && event.details.from && event.details.to && (
                    <span>{(labels as Record<string, string>)[String(event.details.from)] ?? event.details.from} ← {(labels as Record<string, string>)[String(event.details.to)] ?? event.details.to}</span>
                  )}
                  {event.details.grand_total != null && (
                    <span>{isEnglish ? "Total: " : "الإجمالي: "}{formatCurrency(event.details.grand_total, document.currency_code, document.document_language)}</span>
                  )}
                </div>
                <time dateTime={event.created_at}>{formatDateTime(event.created_at)}</time>
              </li>
            ))}
          </ol>
        ) : <p>لا توجد تغييرات مسجلة بعد.</p>}
      </section>
    </QuoteWorkspace>
  );
}

function formatCurrency(value: string | number, currency: string, language: "ar" | "en" = "ar") {
  return new Intl.NumberFormat(language === "en" ? "en-SA" : "ar-SA-u-nu-latn", {
    style: "currency",
    currency,
    maximumFractionDigits: 2,
  }).format(Number(value));
}

function formatQuantity(value: string | number, language: "ar" | "en" = "ar") {
  return new Intl.NumberFormat(language === "en" ? "en-SA" : "ar-SA-u-nu-latn", { maximumFractionDigits: 4 }).format(Number(value));
}

function formatDate(value: string, language: "ar" | "en" = "ar") {
  return new Intl.DateTimeFormat(language === "en" ? "en-SA" : "ar-SA-u-nu-latn", { dateStyle: "medium" }).format(
    new Date(`${value}T00:00:00`),
  );
}

function formatDateTime(value: string) {
  return new Intl.DateTimeFormat("ar-SA-u-nu-latn", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}

function eventLabel(event: QuoteEvent) {
  const names: Record<string, string> = {
    created: "إنشاء العرض",
    draft_updated: "تعديل المسودة",
    status_changed: "تغيير حالة العرض",
  };
  return names[event.event_type] ?? "تحديث العرض";
}

function isUuid(value: string) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    value,
  );
}
