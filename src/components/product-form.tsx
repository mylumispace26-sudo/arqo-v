"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent, type ReactNode } from "react";
import { saveProduct, type ProductSaveState } from "@/app/products/actions";
import type { CategoryRow, ProductRow } from "@/lib/products/server";
import type { ProductFormInput } from "@/lib/products/validation";

type Props = {
  product: ProductRow | null;
  categories: CategoryRow[];
  suppliers: { id: string; name: string }[];
  defaultTaxRate: string | number | null;
  currencyCode: string;
  // للقراءة فقط عند غياب products.edit (أو products.create للمنتج الجديد). الحماية الفعلية في الخادم وRLS.
  readOnly?: boolean;
};

export function ProductForm({ product, categories, suppliers, defaultTaxRate, currencyCode, readOnly = false }: Props) {
  const router = useRouter();
  const [values, setValues] = useState<ProductFormInput>(() => toFormValues(product, currencyCode));
  const [state, setState] = useState<ProductSaveState>({});
  const [pending, setPending] = useState(false);

  function update<K extends keyof ProductFormInput>(key: K, value: ProductFormInput[K]) {
    setValues((current) => ({ ...current, [key]: value }));
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setState({});
    const result = await saveProduct(product?.id ?? null, values);
    setPending(false);
    if (result.error) {
      setState(result);
      return;
    }
    if (result.id) router.push(`/products/${result.id}`);
  }

  const errors = state.fieldErrors ?? {};
  const isService = values.product_type === "service";

  return (
    <form className="product-form" onSubmit={handleSubmit} noValidate>
      <fieldset className="product-form-fields" disabled={readOnly}>
      {state.error && <p className="form-message error">{state.error}</p>}

      <section className="product-form-section">
        <h3>البيانات الأساسية</h3>
        <div className="product-form-grid">
          <Field error={errors.name_ar} label="اسم المنتج" wide>
            <input onChange={(e) => update("name_ar", e.target.value)} required value={values.name_ar} />
          </Field>
          <Field error={errors.sku} hint="يُنشأ تلقائيًا إن تركته فارغًا" label="رمز SKU">
            <input onChange={(e) => update("sku", e.target.value)} value={values.sku} />
          </Field>
          <Field error={errors.barcode} label="الباركود">
            <input inputMode="numeric" onChange={(e) => update("barcode", e.target.value)} value={values.barcode} />
          </Field>
          <Field label="نوع العنصر">
            <select onChange={(e) => update("product_type", e.target.value)} value={values.product_type}>
              <option value="product">منتج</option>
              <option value="service">خدمة</option>
            </select>
          </Field>
          <Field error={errors.unit} label="وحدة القياس">
            <input onChange={(e) => update("unit", e.target.value)} placeholder="قطعة" value={values.unit} />
          </Field>
          <Field error={errors.quantity} label="الكمية">
            <input inputMode="decimal" onChange={(e) => update("quantity", e.target.value)} value={values.quantity ?? ""} />
          </Field>
          <Field label="التصنيف">
            <select onChange={(e) => update("category_id", e.target.value)} value={values.category_id}>
              <option value="">بدون تصنيف</option>
              {categories.filter((category) => category.is_active || category.id === values.category_id).map((category) => (
                <option key={category.id} value={category.id}>{category.name}</option>
              ))}
            </select>
          </Field>
          <Field error={errors.description} label="الوصف" wide>
            <textarea onChange={(e) => update("description", e.target.value)} rows={3} value={values.description} />
          </Field>
        </div>
      </section>

      <section className="product-form-section">
        <h3>البيانات المالية</h3>
        <div className="product-form-grid">
          <Field error={errors.sale_price} label={isService ? "سعر الخدمة" : "سعر البيع"}>
            <input inputMode="decimal" onChange={(e) => update("sale_price", e.target.value)} value={values.sale_price} />
          </Field>
          <Field error={errors.cost_price} label="سعر الشراء">
            <input inputMode="decimal" onChange={(e) => update("cost_price", e.target.value)} value={values.cost_price} />
          </Field>
          <Field error={errors.currency_code} label="العملة">
            <input maxLength={3} onChange={(e) => update("currency_code", e.target.value.toUpperCase())} value={values.currency_code} />
          </Field>
          <Field label="نوع الخصم الافتراضي">
            <select onChange={(e) => update("default_discount_type", e.target.value)} value={values.default_discount_type}>
              <option value="fixed">مبلغ ثابت</option>
              <option value="percent">نسبة مئوية</option>
            </select>
          </Field>
          <Field error={errors.default_discount_value} label="قيمة الخصم الافتراضي">
            <input inputMode="decimal" onChange={(e) => update("default_discount_value", e.target.value)} value={values.default_discount_value} />
          </Field>
          <Field label="الضريبة">
            <select onChange={(e) => update("tax_mode", e.target.value)} value={values.tax_mode}>
              <option value="default">حسب إعدادات الشركة{defaultTaxRate !== null ? ` (${defaultTaxRate}%)` : ""}</option>
              <option value="custom">نسبة خاصة بالمنتج</option>
              <option value="exempt">معفى من الضريبة</option>
            </select>
          </Field>
          {values.tax_mode === "custom" && (
            <Field error={errors.tax_rate} label="نسبة الضريبة %">
              <input inputMode="decimal" onChange={(e) => update("tax_rate", e.target.value)} value={values.tax_rate} />
            </Field>
          )}
        </div>
      </section>

      <section className="product-form-section">
        <h3>بيانات إضافية</h3>
        <div className="product-form-grid">
          <Field error={errors.supplier_id} label="المورد الافتراضي">
            <select onChange={(e) => update("supplier_id", e.target.value)} value={values.supplier_id}>
              <option value="">بدون مورد</option>
              {suppliers.map((supplier) => <option key={supplier.id} value={supplier.id}>{supplier.name}</option>)}
            </select>
          </Field>
          <Field label="حالة المنتج">
            <select onChange={(e) => update("is_active", e.target.value === "active")} value={values.is_active ? "active" : "archived"}>
              <option value="active">نشط</option>
              <option value="archived">مؤرشف</option>
            </select>
          </Field>
          <Field error={errors.internal_notes} label="ملاحظات داخلية" wide>
            <textarea onChange={(e) => update("internal_notes", e.target.value)} rows={3} value={values.internal_notes} />
          </Field>
        </div>
        <p className="product-form-note">
          رفع الصورة يُفعَّل في الخطوة التالية. تعديل السعر لا يغيّر أسعار عروض الأسعار أو الفواتير القديمة.
        </p>
      </section>
      </fieldset>

      <div className="product-form-actions">
        <Link className="button" href={product ? `/products/${product.id}` : "/products"}>{readOnly ? "رجوع" : "إلغاء"}</Link>
        {!readOnly && (
          <button className="button button-primary" disabled={pending} type="submit">
            {pending ? "جارٍ الحفظ..." : product ? "حفظ التعديلات" : "إضافة المنتج"}
          </button>
        )}
      </div>
    </form>
  );
}

function Field({
  label,
  error,
  hint,
  wide,
  children,
}: {
  label: string;
  error?: string;
  hint?: string;
  wide?: boolean;
  children: ReactNode;
}) {
  return (
    <label className={`product-field${wide ? " wide" : ""}${error ? " has-error" : ""}`}>
      <span>{label}</span>
      {children}
      {hint && !error && <small>{hint}</small>}
      {error && <small className="field-error">{error}</small>}
    </label>
  );
}

function toFormValues(product: ProductRow | null, currencyCode: string): ProductFormInput {
  if (!product) {
    return {
      name_ar: "",
      sku: "",
      barcode: "",
      description: "",
      unit: "قطعة",
      category_id: "",
      product_type: "product",
      sale_price: "",
      cost_price: "",
      currency_code: currencyCode,
      default_discount_type: "fixed",
      default_discount_value: "",
      tax_mode: "default",
      tax_rate: "",
      supplier_id: "",
      internal_notes: "",
      is_active: true,
      quantity: "0",
    };
  }
  return {
    name_ar: product.name_ar,
    sku: product.sku ?? "",
    barcode: product.barcode ?? "",
    description: product.description ?? "",
    unit: product.unit,
    category_id: product.category_id ?? "",
    product_type: product.product_type,
    sale_price: String(product.sale_price),
    cost_price: String(product.cost_price),
    currency_code: product.currency_code,
    default_discount_type: product.default_discount_type,
    default_discount_value: String(product.default_discount_value),
    tax_mode: product.tax_mode,
    tax_rate: product.tax_rate === null ? "" : String(product.tax_rate),
    supplier_id: product.supplier_id ?? "",
    internal_notes: product.internal_notes ?? "",
    is_active: product.is_active,
    quantity: String(Number(product.quantity ?? 0)),
  };
}
