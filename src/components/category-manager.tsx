"use client";

import { useState, type FormEvent } from "react";
import { removeOrArchiveCategory, saveCategory } from "@/app/products/actions";
import type { CategoryRow } from "@/lib/products/server";

// كل عملية لها صلاحيتها: products.create للإضافة، products.edit للتعديل، products.delete للحذف/الأرشفة.
export function CategoryManager({
  categories,
  canCreate = true,
  canEdit = true,
  canDelete = true,
}: {
  categories: CategoryRow[];
  canCreate?: boolean;
  canEdit?: boolean;
  canDelete?: boolean;
}) {
  const [name, setName] = useState("");
  const [parentId, setParentId] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [message, setMessage] = useState<{ type: "error" | "success"; text: string } | null>(null);
  const [pending, setPending] = useState(false);

  async function submitNew(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setMessage(null);
    const result = await saveCategory(null, name, parentId);
    setPending(false);
    if (result.error) return setMessage({ type: "error", text: result.error });
    setName("");
    setParentId("");
    setMessage({ type: "success", text: "تمت إضافة التصنيف." });
  }

  async function submitEdit(categoryId: string, parent: string | null) {
    setPending(true);
    setMessage(null);
    const result = await saveCategory(categoryId, editName, parent ?? "");
    setPending(false);
    if (result.error) return setMessage({ type: "error", text: result.error });
    setEditingId(null);
    setMessage({ type: "success", text: "تم تحديث التصنيف." });
  }

  async function removeCategory(category: CategoryRow) {
    if (!window.confirm(`حذف أو أرشفة "${category.name}"؟ إذا كان مستخدمًا سيتم أرشفته فقط.`)) return;
    setPending(true);
    setMessage(null);
    const result = await removeOrArchiveCategory(category.id);
    setPending(false);
    if (result.error) return setMessage({ type: "error", text: result.error });
    setMessage({
      type: "success",
      text: result.archived ? "التصنيف مستخدم، تمت أرشفته." : "تم حذف التصنيف.",
    });
  }

  const activeCategories = categories.filter((category) => category.is_active);
  const nameById = new Map(categories.map((category) => [category.id, category.name]));

  return (
    <div className="category-manager">
      {message && <p className={`form-message ${message.type}`}>{message.text}</p>}

      {canCreate && (
      <form className="category-form" onSubmit={submitNew}>
        <label>
          <span>اسم التصنيف</span>
          <input maxLength={120} onChange={(event) => setName(event.target.value)} required value={name} />
        </label>
        <label>
          <span>التصنيف الأب (اختياري)</span>
          <select onChange={(event) => setParentId(event.target.value)} value={parentId}>
            <option value="">تصنيف رئيسي</option>
            {activeCategories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
          </select>
        </label>
        <button className="button button-primary" disabled={pending} type="submit">إضافة تصنيف</button>
      </form>
      )}

      {categories.length ? (
        <ul className="category-list">
          {categories.map((category) => (
            <li className={category.is_active ? "" : "archived"} key={category.id}>
              {editingId === category.id ? (
                <>
                  <input maxLength={120} onChange={(event) => setEditName(event.target.value)} value={editName} />
                  <button className="button" disabled={pending} onClick={() => submitEdit(category.id, category.parent_id)} type="button">حفظ</button>
                  <button className="button" onClick={() => setEditingId(null)} type="button">إلغاء</button>
                </>
              ) : (
                <>
                  <span>
                    {category.name}
                    {category.parent_id && nameById.get(category.parent_id) && <small> ← {nameById.get(category.parent_id)}</small>}
                    {!category.is_active && <small> · مؤرشف</small>}
                  </span>
                  {canEdit && (
                    <button className="button" onClick={() => { setEditingId(category.id); setEditName(category.name); }} type="button">تعديل</button>
                  )}
                  {canDelete && (
                    <button className="button" disabled={pending} onClick={() => removeCategory(category)} type="button">حذف / أرشفة</button>
                  )}
                </>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="sales-result-limit">لا توجد تصنيفات بعد. أضف تصنيفًا لتنظيم المنتجات.</p>
      )}
    </div>
  );
}
