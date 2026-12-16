"use client";

import Link from "next/link";
import {
  useActionState,
  useEffect,
  useMemo,
  useRef,
  useState,
  startTransition,
  useTransition,
  type FormEvent,
} from "react";
import { useRouter } from "next/navigation";
import { saudiToday } from "@/lib/sales/period";
import readXlsxFile from "read-excel-file/browser";
import {
  createQuoteCustomer,
  saveQuoteDraft,
  type FormState,
} from "@/app/actions";
import {
  calculateQuoteLine,
  calculateQuoteTotals,
  calculateQuoteWithDiscount,
  type DiscountType,
} from "@/lib/quotes/calculations";
import { QuoteWorkspace } from "@/components/quote-workspace";
import { addDaysIso, daysBetween } from "@/lib/quotes/validity";
import { quoteItemImageError } from "@/lib/quotes/image-rules";
import { DEFAULT_QUOTE_TERMS } from "@/lib/quotes/default-terms";

type Customer = {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
};
type Product = {
  id: string;
  sku: string | null;
  barcode: string | null;
  name_ar: string;
  name_en: string | null;
  description: string | null;
  unit: string;
  sale_price: string | number;
  tax_rate: string | number | null;
  image_url: string | null;
};
type QuoteLine = {
  key: string;
  existingItemId: string | null;
  imagePath: string | null;
  imageUrl: string | null;
  imageFile: File | null;
  imageError: string;
  productId: string;
  productSearch: string;
  name: string;
  description: string;
  unit: string;
  quantity: string;
  unitPrice: string;
  discountType: DiscountType;
  discountValue: string;
  taxRate: string;
};
type ImportedLine = {
  row: number;
  productId: string;
  name: string;
  unit: string;
  quantity: string;
  unitPrice: string;
  discountValue: string;
  taxRate: string;
};
type QuoteRecord = {
  id: string;
  quote_number: string;
  status: string;
  document_language: "ar" | "en";
  issue_date: string;
  expiry_date: string | null;
  delivery_days?: number | null;
  customer_id: string | null;
  title: string;
  notes: string | null;
  terms: string | null;
  currency_code: string;
};

const initialFormState: FormState = {};

function makeLine(taxRate: string): QuoteLine {
  return {
    key: globalThis.crypto.randomUUID(),
    existingItemId: null,
    imagePath: null,
    imageUrl: null,
    imageFile: null,
    imageError: "",
    productId: "",
    productSearch: "",
    name: "",
    description: "",
    unit: "قطعة",
    quantity: "1",
    unitPrice: "0",
    discountType: "percent",
    discountValue: "0",
    taxRate,
  };
}

export function QuoteEditor({
  companyName,
  displayName,
  email,
  customers: savedCustomers,
  products,
  settings,
  quote,
  initialItems,
  canSave = true,
}: {
  // يأتي من الخادم: quotes.create للعرض الجديد، quotes.edit للتعديل. الحماية الفعلية في قاعدة البيانات.
  canSave?: boolean;
  companyName: string;
  displayName: string;
  email: string;
  customers: Customer[];
  products: Product[];
  settings: {
    number_prefix: string;
    next_number: number;
    number_padding: number;
    currency_code: string;
    default_tax_rate: string | number | null;
    default_terms: string | null;
  };
  quote: QuoteRecord | null;
  initialItems: Array<{
    id: string;
    product_id: string | null;
    name_snapshot: string;
    description_snapshot: string | null;
    unit_snapshot: string;
    quantity: string | number;
    unit_price: string | number;
    discount_type: string;
    discount_value: string | number;
    tax_rate: string | number;
    image_path: string | null;
    image_url: string | null;
  }>;
}) {
  const router = useRouter();
  // الضريبة الافتراضية 15% إذا لم تُحدد في إعدادات العروض.
  const defaultTax = String(settings.default_tax_rate ?? "15");
  const [customers, setCustomers] = useState(savedCustomers);
  const [productMenuKey, setProductMenuKey] = useState<string | null>(null);
  const [customerMenuOpen, setCustomerMenuOpen] = useState(false);
  const [customerId, setCustomerId] = useState(quote?.customer_id ?? "");
  const [customerSearch, setCustomerSearch] = useState(
    (() => {
      const customer = savedCustomers.find((item) => item.id === quote?.customer_id);
      return customer ? customerOptionLabel(customer) : "";
    })(),
  );
  const previewUrls = useRef(new Set<string>());
  const imageInputs = useRef(new Map<string, HTMLInputElement>());
  useEffect(
    () => () => {
      for (const url of previewUrls.current) URL.revokeObjectURL(url);
    },
    [],
  );
  const [lines, setLines] = useState<QuoteLine[]>(
    initialItems.length
      ? initialItems.map((item) => ({
          key: item.id,
          existingItemId: item.id,
          imagePath: item.image_path,
          imageUrl: item.image_url,
          imageFile: null,
          imageError: "",
          productId: item.product_id ?? "",
          productSearch: "",
          name: item.name_snapshot,
          description: item.description_snapshot ?? "",
          unit: item.unit_snapshot,
          quantity: String(item.quantity),
          unitPrice: String(item.unit_price),
          discountType: item.discount_type as DiscountType,
          discountValue: String(item.discount_value),
          taxRate: String(item.tax_rate),
        }))
      : [makeLine(defaultTax)],
  );
  const [issueDate, setIssueDate] = useState(
    quote?.issue_date ?? saudiToday(),
  );
  const [documentLanguage, setDocumentLanguage] = useState<"ar" | "en">(
    quote?.document_language ?? "ar",
  );
  // مدة الصلاحية بالأيام (افتراضيًا يومان)؛ تاريخ الانتهاء يُحسب من تاريخ الإصدار.
  const [validityDays, setValidityDays] = useState(
    quote?.expiry_date ? String(daysBetween(quote.issue_date, quote.expiry_date)) : "2",
  );
  const expiryDate = addDaysIso(issueDate, Number(validityDays) || 0);
  const [deliveryDays, setDeliveryDays] = useState(
    quote?.delivery_days === null || quote?.delivery_days === undefined ? "7" : String(quote.delivery_days),
  );
  const deliveryDaysInvalid = deliveryDays !== "" && Number(deliveryDays) > 365;
  // الموضوع ثابت "عرض سعر". الشروط تبدأ من العرض المحفوظ أو إعدادات العروض أو النموذج الافتراضي، وتُعدَّل لكل عرض.
  const title = "عرض سعر";
  const notes = quote?.notes ?? "";
  const [terms, setTerms] = useState(
    quote?.terms || settings.default_terms || DEFAULT_QUOTE_TERMS,
  );
  // لا يوجد خصم عام في المحرر المبسط؛ يبقى الحقل في الحفظ بقيمة صفرية.
  const overallDiscountType: DiscountType = "percent";
  const overallDiscountValue = "0";
  const [showCustomerForm, setShowCustomerForm] = useState(false);
  const [importedRows, setImportedRows] = useState<ImportedLine[]>([]);
  const [importMessage, setImportMessage] = useState("");
  const [importPending, setImportPending] = useState(false);
  const [customerError, setCustomerError] = useState("");
  const [customerPending, startCustomerTransition] = useTransition();
  const [saveState, saveAction, savePending] = useActionState(
    saveQuoteDraft,
    initialFormState,
  );

  const quoteNumber = useMemo(() => {
    if (quote) return quote.quote_number;
    return `${settings.number_prefix}-${String(settings.next_number).padStart(
      settings.number_padding,
      "0",
    )}`;
  }, [quote, settings]);
  const baseCalculations = lines.map((line) => {
    try {
      return calculateQuoteLine(line);
    } catch {
      return null;
    }
  });
  let calculations = baseCalculations;
  let totals = calculateQuoteTotals(baseCalculations.filter((line) => line !== null));
  let calculationError = "";
  if (baseCalculations.every((line) => line !== null)) {
    try {
      const result = calculateQuoteWithDiscount(lines, {
        type: overallDiscountType,
        value: overallDiscountValue,
      });
      calculations = result.calculatedLines;
      totals = result.totals;
    } catch (error) {
      calculationError = error instanceof Error ? error.message : "تحقق من الخصم العام.";
    }
  }

  useEffect(() => {
    if (saveState.quoteId) {
      const skipped = saveState.skippedImages ?? [];
      const query = skipped.length ? `?skipped=${encodeURIComponent(skipped.join("|"))}` : "";
      router.push(`/quotes/${saveState.quoteId}${query}`);
    }
  }, [router, saveState.quoteId, saveState.skippedImages]);

  function updateLine(key: string, updates: Partial<QuoteLine>) {
    setLines((current) =>
      current.map((line) => (line.key === key ? { ...line, ...updates } : line)),
    );
  }

  function chooseLineImage(key: string, file?: File) {
    if (!file) return;
    const error = quoteItemImageError(file);
    if (error) {
      updateLine(key, { imageError: error });
      return;
    }
    const imageUrl = URL.createObjectURL(file);
    previewUrls.current.add(imageUrl);
    updateLine(key, { imageFile: file, imageUrl, imageError: "" });
  }

  function submitQuote(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    // كل إرسال ناجح ينشئ عرضًا جديدًا، فلا يُسمح بإرسال ثانٍ أثناء الحفظ.
    if (savePending) return;
    const formData = new FormData(event.currentTarget);
    for (const line of lines) {
      if (line.imageFile) {
        formData.set(`image_${line.key}`, line.imageFile, line.imageFile.name);
      }
    }
    startTransition(() => saveAction(formData));
  }

  function moveLine(index: number, direction: -1 | 1) {
    setLines((current) => {
      const target = index + direction;
      if (target < 0 || target >= current.length) return current;
      const reordered = [...current];
      [reordered[index], reordered[target]] = [reordered[target], reordered[index]];
      return reordered;
    });
  }

  function duplicateLine(index: number) {
    saveImmediately.current = true;
    setLines((current) => {
      const source = current[index];
      if (!source) return current;
      const copy = {
        ...source,
        key: globalThis.crypto.randomUUID(),
        existingItemId: null,
      };
      return [...current.slice(0, index + 1), copy, ...current.slice(index + 1)];
    });
  }

  function addCustomer(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    setCustomerError("");
    startCustomerTransition(async () => {
      const result = await createQuoteCustomer(initialFormState, formData);
      const newCustomer = result.customer;
      if (!newCustomer) {
        setCustomerError(result.error ?? "تعذرت إضافة العميل.");
        return;
      }
      setCustomers((current) =>
        [...current, newCustomer].sort((a, b) =>
          a.name.localeCompare(b.name, "ar"),
        ),
      );
      setCustomerId(newCustomer.id);
      setCustomerSearch(customerOptionLabel(newCustomer));
      setShowCustomerForm(false);
    });
  }

  function selectProduct(line: QuoteLine, value: string) {
    const folded = value.trim().toLocaleLowerCase();
    const product = products.find((entry) =>
      [entry.name_ar, entry.sku, entry.barcode, productLabel(entry)]
        .filter(Boolean)
        .some((candidate) => candidate?.toLocaleLowerCase() === folded),
    );
    if (!product) {
      updateLine(line.key, { productId: "", productSearch: value, name: value });
      return;
    }
    applyProduct(line, product);
  }

  function applyProduct(line: QuoteLine, product: Product) {
    setProductMenuKey(null);
    saveImmediately.current = true;
    if (line.imageUrl?.startsWith("blob:")) {
      URL.revokeObjectURL(line.imageUrl);
      previewUrls.current.delete(line.imageUrl);
    }
    const imageInput = imageInputs.current.get(line.key);
    if (imageInput) imageInput.value = "";
    updateLine(line.key, {
      productId: product.id,
      productSearch: productLabel(product),
      name: product.name_ar,
      description: product.description ?? "",
      unit: product.unit || "قطعة",
      unitPrice: String(product.sale_price),
      taxRate: String(product.tax_rate ?? settings.default_tax_rate ?? 0),
      // استبدال المنتج يبدّل صورته تلقائيًا، ولا يترك صورة يدوية من المنتج السابق.
      imagePath: null,
      imageUrl: product.image_url,
      imageFile: null,
      imageError: "",
    });
  }

  function customerMatches(query: string) {
    const folded = query.trim().toLocaleLowerCase();
    const matches = folded
      ? customers.filter((entry) =>
          [entry.name, entry.phone, entry.email]
            .filter(Boolean)
            .some((candidate) => candidate!.toLocaleLowerCase().includes(folded)),
        )
      : customers;
    return matches.slice(0, 40);
  }

  function productMatches(query: string) {
    const folded = query.trim().toLocaleLowerCase();
    const matches = folded
      ? products.filter((entry) =>
          [entry.name_ar, entry.name_en, entry.sku, entry.barcode]
            .filter(Boolean)
            .some((candidate) => candidate!.toLocaleLowerCase().includes(folded)),
        )
      : products;
    return matches.slice(0, 40);
  }

  async function readExcel(file?: File) {
    if (!file) return;
    setImportPending(true);
    setImportMessage("");
    setImportedRows([]);
    try {
      const sheets = await readXlsxFile(file);
      const rows = sheets[0]?.data ?? [];
      if (rows.length < 2) {
        throw new Error("يجب أن يحتوي الملف على صف عناوين وصف بيانات واحد على الأقل.");
      }

      const headings = rows[0].map(normalizeHeader);
      const column = (aliases: string[]) =>
        headings.findIndex((heading) =>
          aliases.some((alias) => heading === normalizeHeader(alias)),
        );
      const nameCol = column(["اسم المنتج", "اسم البند", "المنتج", "البند", "name", "product"]);
      const skuCol = column(["sku", "رمز المنتج", "كود المنتج", "barcode", "الباركود"]);
      const quantityCol = column(["الكمية", "quantity", "qty"]);
      const priceCol = column(["سعر الوحدة", "السعر", "unit price", "price"]);
      const unitCol = column(["الوحدة", "unit"]);
      const discountCol = column(["الخصم", "نسبة الخصم", "discount", "discount percent"]);
      const taxCol = column(["الضريبة", "نسبة الضريبة", "tax", "tax rate"]);
      if (nameCol < 0 && skuCol < 0) {
        throw new Error("لم نجد عمود اسم المنتج أو SKU في الصف الأول.");
      }
      if (quantityCol < 0 || priceCol < 0) {
        throw new Error("أضف عمودي الكمية وسعر الوحدة إلى الملف.");
      }

      const parsed = rows.slice(1, 501).map((cells, index) => {
        const getCell = (col: number) => (col < 0 ? "" : cellText(cells[col]));
        const rawName = getCell(nameCol);
        const sku = getCell(skuCol).toLocaleLowerCase();
        const product =
          products.find((entry) =>
            [entry.sku, entry.barcode]
              .filter(Boolean)
              .some((value) => value?.toLocaleLowerCase() === sku),
          ) ??
          products.find(
            (entry) =>
              entry.name_ar.toLocaleLowerCase() === rawName.toLocaleLowerCase(),
          );
        return {
          row: index + 2,
          productId: product?.id ?? "",
          name: product?.name_ar ?? rawName,
          unit: getCell(unitCol) || product?.unit || "قطعة",
          quantity: getCell(quantityCol),
          unitPrice: getCell(priceCol) || String(product?.sale_price ?? ""),
          discountValue: getCell(discountCol) || "0",
          taxRate:
            getCell(taxCol) ||
            String(product?.tax_rate ?? settings.default_tax_rate ?? 0),
        };
      }).filter((line) => line.name || line.quantity || line.unitPrice);
      if (!parsed.length) throw new Error("لم نعثر على بنود قابلة للاستيراد.");
      setImportedRows(parsed);
      if (rows.length > 501) {
        setImportMessage("تمت معاينة أول 500 بند فقط.");
      }
    } catch (error) {
      setImportMessage(
        error instanceof Error ? error.message : "تعذرت قراءة ملف Excel.",
      );
    } finally {
      setImportPending(false);
    }
  }

  function importRowError(line: ImportedLine) {
    if (!line.name.trim()) return "اسم البند مطلوب";
    if (!validPositive(line.quantity)) return "الكمية غير صالحة";
    if (!validNonNegative(line.unitPrice)) return "السعر غير صالح";
    if (!validNonNegative(line.discountValue)) return "الخصم غير صالح";
    if (!validNonNegative(line.taxRate) || Number(line.taxRate) > 100) {
      return "الضريبة غير صالحة";
    }
    return "";
  }

  function applyImportedRows() {
    const validRows = importedRows.filter((line) => !importRowError(line));
    if (!validRows.length) return;
    saveImmediately.current = true;
    setLines((current) => [
      ...current,
      ...validRows.map((row) => {
        const line = makeLine(defaultTax);
        const matched = products.find((product) => product.id === row.productId);
        return {
          ...line,
          productId: row.productId,
          imageUrl: matched?.image_url ?? null,
          productSearch: matched ? productLabel(matched) : "",
          name: row.name,
          unit: row.unit,
          quantity: row.quantity,
          unitPrice: row.unitPrice,
          discountValue: row.discountValue,
          taxRate: row.taxRate,
        };
      }),
    ]);
    setImportedRows([]);
  }

  const draft = JSON.stringify({
    issueDate,
    expiryDate,
    deliveryDays,
    documentLanguage,
    customerId,
    title,
    notes,
    terms,
    overallDiscountType,
    overallDiscountValue,
    lines: lines.map(
      ({
        productId,
        name,
        description,
        unit,
        quantity,
        unitPrice,
        discountType,
        discountValue,
        taxRate,
        key,
        imagePath,
      }) => ({
        key,
        productId,
        name,
        description,
        unit,
        quantity,
        unitPrice,
        discountType,
        discountValue,
        taxRate,
        // الحفظ يعيد إنشاء البنود بمعرّفات جديدة، فلا نرسل المعرّف القديم؛ الصور تُنسخ من التخزين بمسارها.
        existingItemId: null,
        imagePath,
      }),
    ),
  });

  // الحفظ التلقائي: يحفظ المسودة بعد توقف التعديل بثانيتين، ويحفظ فورًا عند إضافة منتج أو بند.
  // لا يعمل حفظان معًا: إن تغيّر شيء أثناء الحفظ، يُحفظ آخر مسودة فور انتهاء الحفظ الجاري.
  const [autosaveQuoteId, setAutosaveQuoteId] = useState<string | null>(quote?.id ?? null);
  const [autosaveMessage, setAutosaveMessage] = useState("");
  const latestDraft = useRef(draft);
  const autosaveIdRef = useRef<string | null>(quote?.id ?? null);
  const saveImmediately = useRef(false);
  const autosaveRunning = useRef(false);
  const autosaveQueued = useRef(false);

  useEffect(() => {
    latestDraft.current = draft;
  }, [draft]);

  async function runAutosave() {
    if (autosaveRunning.current) {
      autosaveQueued.current = true;
      return;
    }
    autosaveRunning.current = true;
    try {
      do {
        autosaveQueued.current = false;
        const payload = new FormData();
        payload.set("draft", latestDraft.current);
        if (autosaveIdRef.current) payload.set("quote_id", autosaveIdRef.current);
        const result = await saveQuoteDraft(initialFormState, payload);
        if (result.error) {
          setAutosaveMessage(`تعذر الحفظ التلقائي: ${result.error}`);
          break;
        }
        if (result.quoteId) {
          autosaveIdRef.current = result.quoteId;
          setAutosaveQuoteId(result.quoteId);
          if (!quote) window.history.replaceState(null, "", `/quotes/${result.quoteId}/edit`);
        }
        setAutosaveMessage(
          `تم الحفظ التلقائي الساعة ${new Date().toLocaleTimeString("ar-SA", { hour: "2-digit", minute: "2-digit" })}`,
        );
      } while (autosaveQueued.current);
    } finally {
      autosaveRunning.current = false;
    }
  }
  // مرجع إلى أحدث نسخة من الدالة، حتى لا تُعاد جدولة الحفظ بسبب تغيّر الدالة في كل عرض.
  const runAutosaveRef = useRef(runAutosave);
  runAutosaveRef.current = runAutosave;

  useEffect(() => {
    const immediate = saveImmediately.current;
    saveImmediately.current = false;
    if (!canSave || savePending || calculationError || !customerId || lines.length === 0) return;
    if (!lines.every((line) => line.name.trim() && Number(line.quantity) > 0 && line.unitPrice.trim() !== "")) return;
    // الصور الجديدة غير المرفوعة بعد تُحفظ مع الزر الرئيسي فقط.
    if (lines.some((line) => line.imageFile)) return;
    const timer = window.setTimeout(() => void runAutosaveRef.current(), immediate ? 0 : 2000);
    return () => window.clearTimeout(timer);
  }, [draft, canSave, savePending, calculationError, customerId, lines, quote]);

  return (
    <QuoteWorkspace
      companyName={companyName}
      displayName={displayName}
      email={email}
      title={quote ? "تعديل عرض السعر" : "عرض سعر جديد"}
    >
      <header className="quote-editor-heading">
        <div>
          <Link className="quote-back-link" href="/quotes">← العودة للعروض</Link>
          <h2>{quote ? "تعديل المسودة" : "إنشاء عرض سعر"}</h2>
          <p>تُحفظ نسخة ثابتة من بيانات العرض عند إنشائه.</p>
        </div>
        <div className="quote-number-preview">
          <span>رقم العرض</span>
          <strong>{quoteNumber}</strong>
        </div>
      </header>

      <form action={saveAction} className="quote-editor-form" onSubmit={submitQuote}>
        <input name="draft" type="hidden" value={draft} />
        {autosaveQuoteId && <input name="quote_id" type="hidden" value={autosaveQuoteId} />}

        <section className="quote-editor-section">
          <SectionHeading number="1" title="بيانات العرض" description="العميل والتواريخ والتفاصيل الأساسية" />
          <div className="quote-form-grid">
            <label>
              العميل <em>*</em>
              <span className="quote-customer-field">
                <span className="quote-customer-input-wrap">
                  <input
                    aria-autocomplete="list"
                    aria-expanded={customerMenuOpen}
                    autoComplete="off"
                    onBlur={() => setCustomerMenuOpen(false)}
                    onChange={(event) => {
                      const value = event.target.value;
                      const selected = customers.find((customer) => customerOptionLabel(customer) === value);
                      setCustomerSearch(value);
                      setCustomerId(selected?.id ?? "");
                      setCustomerMenuOpen(true);
                    }}
                    onFocus={() => setCustomerMenuOpen(true)}
                    onKeyDown={(event) => {
                      if (event.key === "Escape") setCustomerMenuOpen(false);
                    }}
                    placeholder="ابحث بالاسم أو الهاتف أو البريد الإلكتروني"
                    required
                    role="combobox"
                    value={customerSearch}
                  />
                  {customerMenuOpen && (
                    <ul className="quote-product-menu" role="listbox">
                      {customerMatches(customerSearch).length === 0 ? (
                        <li className="quote-product-empty">لا يوجد عميل مطابق. أضفه بزر «عميل جديد».</li>
                      ) : (
                        customerMatches(customerSearch).map((customer) => (
                          <li key={customer.id} role="none">
                            <button
                              aria-selected={customerId === customer.id}
                              className="quote-product-option"
                              onMouseDown={(event) => {
                                event.preventDefault();
                                setCustomerSearch(customerOptionLabel(customer));
                                setCustomerId(customer.id);
                                setCustomerMenuOpen(false);
                              }}
                              role="option"
                              type="button"
                            >
                              <span className="quote-product-thumb" aria-hidden="true">
                                {customer.name.trim().charAt(0) || "؟"}
                              </span>
                              <span className="quote-product-text">
                                <strong>{customer.name}</strong>
                                <small>{[customer.phone, customer.email].filter(Boolean).join(" · ") || "بدون هاتف أو بريد"}</small>
                              </span>
                            </button>
                          </li>
                        ))
                      )}
                    </ul>
                  )}
                </span>
                <button className="button quote-add-customer" onClick={() => setShowCustomerForm(true)} type="button">＋ عميل جديد</button>
              </span>
              {!customerId && customerSearch && (
                <small className="quote-inline-message">اختر عميلًا موجودًا من القائمة أو أضفه إلى دليل العملاء.</small>
              )}
              {customerId && (
                <Link className="text-button" href={`/customers/${customerId}`}>فتح ملف العميل</Link>
              )}
            </label>
            <label>تاريخ الإصدار <em>*</em><input required type="date" value={issueDate} onChange={(event) => setIssueDate(event.target.value)} /></label>
            <label>لغة المستند
              <select value={documentLanguage} onChange={(event) => setDocumentLanguage(event.target.value === "en" ? "en" : "ar")}>
                <option value="ar">العربية</option>
                <option value="en">English</option>
              </select>
            </label>
            <label>مدة صلاحية العرض (أيام)<input inputMode="numeric" value={validityDays} onChange={(event) => setValidityDays(event.target.value.replace(/\D/g, "").slice(0, 3))} /></label>
            <label>مدة التوريد (أيام)<input inputMode="numeric" placeholder="اختياري" value={deliveryDays} onChange={(event) => setDeliveryDays(event.target.value.replace(/\D/g, "").slice(0, 3))} /></label>
          </div>
        </section>

        <section className="quote-editor-section quote-items-section">
          <SectionHeading number="2" title="المنتجات والخدمات" description="اختر منتجًا من مكتبتك أو أضف بندًا خاصًا بالعرض" />
          <div className="quote-item-toolbar">
            <button className="button" onClick={() => setLines((current) => [...current, makeLine(defaultTax)])} type="button">＋ إضافة بند</button>
            <label className="button quote-import-button">
              {importPending ? "جارٍ قراءة الملف…" : "استيراد Excel"}
              <input accept=".xlsx" disabled={importPending} onChange={(event) => void readExcel(event.target.files?.[0])} type="file" />
            </label>
          </div>
          {importMessage && <p className="quote-inline-message" role="status">{importMessage}</p>}

          {importedRows.length > 0 && (
            <section className="quote-import-preview">
              <header className="quote-import-heading">
                <strong>معاينة قبل الإضافة · {importedRows.length} صف</strong>
                <button className="text-button" onClick={() => setImportedRows([])} type="button">إلغاء</button>
              </header>
              <div className="quote-table-scroll">
                <table className="quote-table quote-import-table">
                  <thead><tr><th>الصف</th><th>اسم البند</th><th>الكمية</th><th>سعر الوحدة</th><th>الخصم</th><th>الضريبة</th><th>التحقق</th></tr></thead>
                  <tbody>
                    {importedRows.map((row, rowIndex) => {
                      const issue = importRowError(row);
                      const update = (field: keyof ImportedLine, value: string) =>
                        setImportedRows((current) =>
                          current.map((entry, index) =>
                            index === rowIndex ? { ...entry, [field]: value } : entry,
                          ),
                        );
                      return (
                        <tr key={row.row}>
                          <td>{row.row}</td>
                          <td><input value={row.name} onChange={(event) => update("name", event.target.value)} /></td>
                          <td><input inputMode="decimal" value={row.quantity} onChange={(event) => update("quantity", event.target.value)} /></td>
                          <td><input inputMode="decimal" value={row.unitPrice} onChange={(event) => update("unitPrice", event.target.value)} /></td>
                          <td><input inputMode="decimal" value={row.discountValue} onChange={(event) => update("discountValue", event.target.value)} /></td>
                          <td><input inputMode="decimal" value={row.taxRate} onChange={(event) => update("taxRate", event.target.value)} /></td>
                          <td className={issue ? "quote-import-invalid" : "quote-import-valid"}>{issue || "جاهز"}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <button className="button button-primary" disabled={!importedRows.some((row) => !importRowError(row))} onClick={applyImportedRows} type="button">إضافة البنود السليمة</button>
            </section>
          )}

          <div className="quote-lines quote-lines-compact">
            <div aria-hidden="true" className="quote-line-columns">
              <span>#</span>
              <span>صورة المنتج (تُضاف تلقائيًا)</span>
              <span>المنتج / الصنف <em>*</em></span>
              <span>العدد <em>*</em></span>
              <span>سعر الإفرادي <em>*</em></span>
              <span>الضريبة</span>
              <span>الإجمالي شامل الضريبة</span>
              <span />
            </div>
            {lines.map((line, index) => {
              const taxable = Number(line.taxRate) > 0;
              const calculated = calculations[index];
              const lineLabel = line.name || `البند ${index + 1}`;
              const selectedProduct = products.find((product) => product.id === line.productId);
              return (
                <article
                  className={`quote-line-row${line.imageError ? " has-issue" : ""}`}
                  key={line.key}
                >
                  <span className="quote-line-index">{index + 1}</span>
                  <label
                    className={`quote-line-thumb${line.imageUrl ? " has-image" : ""}`}
                    title={selectedProduct?.image_url
                      ? "ستُضاف صورة المنتج من الكتالوج تلقائيًا. اضغط لتغييرها لصورة خاصة بهذا العرض."
                      : `${line.imageUrl ? "استبدال" : "إضافة"} صورة · JPG أو PNG أو WebP حتى 5 ميجابايت`}
                  >
                    {line.imageUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img alt={`معاينة صورة ${lineLabel}`} src={line.imageUrl} />
                    ) : (
                      <span aria-hidden="true">＋</span>
                    )}
                    <span className="quote-line-thumb-hint" aria-hidden="true">{line.imageUrl ? "تغيير" : "صورة"}</span>
                    <input
                      accept="image/jpeg,image/png,image/webp"
                      aria-label={`صورة البند ${index + 1}`}
                      name={`image_${line.key}`}
                      ref={(input) => {
                        if (input) imageInputs.current.set(line.key, input);
                        else imageInputs.current.delete(line.key);
                      }}
                      onChange={(event) => {
                        const file = event.currentTarget.files?.[0];
                        const error = file ? quoteItemImageError(file) : null;
                        if (error) {
                          event.currentTarget.value = "";
                          updateLine(line.key, { imageError: error });
                          return;
                        }
                        chooseLineImage(line.key, file);
                      }}
                      type="file"
                    />
                  </label>
                  <div className="quote-line-name-wrap">
                    <input
                      aria-autocomplete="list"
                      aria-controls={productMenuKey === line.key ? `quote-product-menu-${line.key}` : undefined}
                      aria-expanded={productMenuKey === line.key}
                      aria-label={`المنتج أو الصنف في البند ${index + 1}`}
                      autoComplete="off"
                      className="quote-line-name"
                      maxLength={180}
                      onBlur={() => setProductMenuKey((current) => (current === line.key ? null : current))}
                      onChange={(event) => {
                        selectProduct(line, event.target.value);
                        setProductMenuKey(line.key);
                      }}
                      onFocus={() => setProductMenuKey(line.key)}
                      onKeyDown={(event) => {
                        if (event.key === "Escape") setProductMenuKey(null);
                      }}
                      placeholder="ابحث بالاسم أو SKU أو الباركود، أو اكتب اسم الصنف"
                      required
                      role="combobox"
                      value={line.name}
                    />
                    {productMenuKey === line.key && (
                      <ul className="quote-product-menu" id={`quote-product-menu-${line.key}`} role="listbox">
                        {productMatches(line.name).length === 0 ? (
                          <li className="quote-product-empty">لا توجد منتجات مطابقة. سيُحفظ الاسم كما هو.</li>
                        ) : (
                          productMatches(line.name).map((product) => (
                            <li key={product.id} role="none">
                              <button
                                className="quote-product-option"
                                onMouseDown={(event) => {
                                  event.preventDefault();
                                  applyProduct(line, product);
                                }}
                                role="option"
                                aria-selected={line.productId === product.id}
                                type="button"
                              >
                                <span className="quote-product-thumb">
                                  {product.image_url ? <img alt="" loading="lazy" src={product.image_url} /> : <span aria-hidden="true">▢</span>}
                                </span>
                                <span className="quote-product-text">
                                  <strong>{product.name_ar}</strong>
                                  <small>
                                    {[product.sku || product.barcode, formatCurrency(String(product.sale_price), settings.currency_code)].filter(Boolean).join(" · ")}
                                  </small>
                                </span>
                              </button>
                            </li>
                          ))
                        )}
                      </ul>
                    )}
                  </div>
                  <input aria-label={`العدد في البند ${index + 1}`} className="quote-line-number" inputMode="decimal" required value={line.quantity} onChange={(event) => updateLine(line.key, { quantity: event.target.value })} />
                  <input aria-label={`سعر الإفرادي في البند ${index + 1}`} className="quote-line-number" inputMode="decimal" required value={line.unitPrice} onChange={(event) => updateLine(line.key, { unitPrice: event.target.value })} />
                  <button
                    aria-label={`البند ${index + 1}: ${taxable ? "ضريبي، اضغط لجعله غير ضريبي" : "غير ضريبي، اضغط لجعله ضريبيًا"}`}
                    aria-pressed={taxable}
                    className={`quote-line-tax${taxable ? " is-taxable" : ""}`}
                    onClick={() => updateLine(line.key, { taxRate: taxable ? "0" : defaultTax })}
                    type="button"
                  >
                    {taxable ? `ضريبي ${line.taxRate}%` : "غير ضريبي"}
                  </button>
                  <div className="quote-line-amount">
                    <strong>{calculated ? formatCurrency(calculated.totalAmount, settings.currency_code) : "تحقق من القيم"}</strong>
                    {calculated && taxable && <small>ضريبة {formatCurrency(calculated.taxAmount, settings.currency_code)}</small>}
                  </div>
                  <span className="quote-line-tools">
                    <button aria-label={`تحريك البند ${index + 1} للأعلى`} disabled={index === 0} onClick={() => moveLine(index, -1)} title="للأعلى" type="button">↑</button>
                    <button aria-label={`تحريك البند ${index + 1} للأسفل`} disabled={index === lines.length - 1} onClick={() => moveLine(index, 1)} title="للأسفل" type="button">↓</button>
                    <button aria-label={`تكرار البند ${index + 1}`} onClick={() => duplicateLine(index)} title="تكرار" type="button">⧉</button>
                    <button aria-label={`حذف البند ${index + 1}`} className="is-danger" disabled={lines.length < 2} onClick={() => setLines((current) => current.filter((entry) => entry.key !== line.key))} title="حذف" type="button">×</button>
                  </span>
                  {line.imageError && (
                    <small className="quote-line-issue" role="alert">
                      {line.imageError}
                    </small>
                  )}
                </article>
              );
            })}
            <button className="quote-line-add" onClick={() => setLines((current) => [...current, makeLine(defaultTax)])} type="button">＋ إضافة بند</button>
          </div>
        </section>

        <div className="quote-bottom-grid">
          <section className="quote-terms-card">
            <header>
              <h3>الشروط والأحكام</h3>
              <button className="text-button" onClick={() => setTerms(settings.default_terms || DEFAULT_QUOTE_TERMS)} type="button">استعادة النموذج</button>
            </header>
            <p className="quote-terms-auto">مدة عرض السعر: {validityDays || "0"} يوم <small>(تُضاف تلقائيًا من مدة الصلاحية)</small></p>
            <textarea
              aria-label="الشروط والأحكام"
              maxLength={10000}
              onChange={(event) => setTerms(event.target.value)}
              rows={4}
              value={terms}
            />
            <small>كل سطر يظهر كبند مستقل في المستند. السطر الذي يبدأ بكلمة &quot;الضمان&quot; يُميَّز باللون الأحمر.</small>
          </section>
          <section className="quote-totals-card">
            <h3>ملخص الإجمالي</h3>
            <TotalRow label="المجموع قبل الضريبة" value={totals.subtotal} currency={settings.currency_code} />
            <TotalRow label="المجموع الخاضع للضريبة" value={totals.taxableTotal} currency={settings.currency_code} />
            <TotalRow label="إجمالي الضريبة" value={totals.taxTotal} currency={settings.currency_code} />
            <div className="quote-grand-total"><span>الإجمالي النهائي</span><strong>{formatCurrency(totals.grandTotal, settings.currency_code)}</strong></div>
            {calculationError && <p className="quote-form-error" role="alert">{calculationError}</p>}
          </section>
        </div>

        {saveState.error && <p className="quote-form-error" role="alert">{saveState.error}</p>}
        {autosaveMessage && <p className="muted" role="status">{autosaveMessage}</p>}
        <div className="quote-editor-actions">
          {!customerId && <small className="quote-inline-message">اختر العميل أولًا لتفعيل حفظ المسودة.</small>}
          <Link className="button" href="/quotes">إلغاء</Link>
          <button className="button button-primary" disabled={!canSave || savePending || deliveryDaysInvalid || !customerId || !lines.length || Boolean(calculationError) || baseCalculations.some((line) => line === null) || Boolean(expiryDate && expiryDate < issueDate)} type="submit">{savePending ? "جارٍ حفظ المسودة…" : "حفظ كمسودة"}</button>
        </div>
      </form>

      {showCustomerForm && (
        <div className="quote-modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setShowCustomerForm(false); }}>
          <section aria-labelledby="quote-new-customer-title" aria-modal="true" className="quote-customer-dialog" role="dialog">
            <button aria-label="إغلاق" className="quote-dialog-close" onClick={() => setShowCustomerForm(false)} type="button">×</button>
            <h3 id="quote-new-customer-title">إضافة عميل جديد</h3>
            <p>سيُضاف العميل إلى ملف شركتك ويمكن اختياره في هذا العرض.</p>
            <form onSubmit={addCustomer}>
              <label>اسم العميل <em>*</em><input autoFocus maxLength={180} minLength={2} name="name" required /></label>
              <label>رقم الهاتف<input maxLength={40} name="phone" /></label>
              <label>اسم المسؤول<input maxLength={120} name="contact_person" /></label>
              <label>العنوان<textarea maxLength={1000} name="address" rows={2} /></label>
              <label>البريد الإلكتروني<input maxLength={320} name="email" type="email" /></label>
              {customerError && <p className="quote-form-error" role="alert">{customerError}</p>}
              <button className="button button-primary" disabled={customerPending} type="submit">{customerPending ? "جارٍ الإضافة…" : "إضافة العميل"}</button>
            </form>
          </section>
        </div>
      )}
    </QuoteWorkspace>
  );
}

function SectionHeading({
  number,
  title,
  description,
}: {
  number: string;
  title: string;
  description: string;
}) {
  return (
    <div className="quote-section-heading">
      <span>{number}</span>
      <div><h3>{title}</h3><p>{description}</p></div>
    </div>
  );
}

function TotalRow({
  label,
  value,
  currency,
}: {
  label: string;
  value: string;
  currency: string;
}) {
  return <div className="quote-total-row"><span>{label}</span><strong>{formatCurrency(value, currency)}</strong></div>;
}

function productLabel(product: Product) {
  const code = product.sku || product.barcode;
  return code ? `${product.name_ar} · ${code}` : product.name_ar;
}

function customerOptionLabel(customer: Customer) {
  return [customer.name, customer.phone, customer.email].filter(Boolean).join(" · ");
}

function normalizeHeader(value: unknown) {
  return cellText(value).toLocaleLowerCase().replace(/[\s_-]+/g, "").trim();
}

function cellText(value: unknown) {
  return value instanceof Date ? value.toISOString().slice(0, 10) : String(value ?? "").trim();
}

function validNonNegative(value: string) {
  return /^\d{1,14}(?:\.\d{1,4})?$/.test(value) && Number.isFinite(Number(value));
}

function validPositive(value: string) {
  return validNonNegative(value) && Number(value) > 0;
}

function formatCurrency(value: string, currency: string) {
  return new Intl.NumberFormat("ar-SA-u-nu-latn", {
    style: "currency",
    currency,
    maximumFractionDigits: 2,
  }).format(Number(value));
}
