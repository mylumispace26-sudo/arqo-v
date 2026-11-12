"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { saveCustomerNote } from "@/app/customers/actions";

type Note = { id: string; content: string; created_at: string; updated_at: string };

// إضافة الملاحظة تتطلب customers.create، وتعديلها customers.edit. الحماية الفعلية في RLS.
export function CustomerNotes({
  customerId,
  notes,
  canAdd = true,
  canEdit = true,
}: {
  customerId: string;
  notes: Note[];
  canAdd?: boolean;
  canEdit?: boolean;
}) {
  const router = useRouter();
  const [content, setContent] = useState("");
  const [editingId, setEditingId] = useState("");
  const [editContent, setEditContent] = useState("");
  const [error, setError] = useState("");
  const [pending, startTransition] = useTransition();

  function save(noteId: string | null, noteContent: string) {
    setError("");
    startTransition(async () => {
      const result = await saveCustomerNote(customerId, noteId, noteContent);
      if (result.error) {
        setError(result.error);
        return;
      }
      setContent("");
      setEditingId("");
      setEditContent("");
      router.refresh();
    });
  }

  return (
    <section className="customer-section customer-notes-panel">
      <header className="customer-section-heading">
        <div><h3>الملاحظات الداخلية</h3><span>{notes.length} ملاحظة</span></div>
      </header>
      {canAdd && (
      <form className="customer-note-compose" onSubmit={(event) => { event.preventDefault(); save(null, content); }}>
        <label className="product-field">
          <span>ملاحظة جديدة</span>
          <textarea maxLength={10000} onChange={(event) => setContent(event.target.value)} placeholder="أضف ملاحظة للفريق حول تعاملات العميل…" rows={3} value={content} />
        </label>
        <button className="button button-primary" disabled={pending || !content.trim()} type="submit">
          {pending ? "جارٍ الحفظ…" : "إضافة ملاحظة"}
        </button>
      </form>
      )}
      {error && <p className="form-message error" role="alert">{error}</p>}
      {notes.length ? (
        <ul className="customer-note-list">
          {notes.map((note) => (
            <li key={note.id}>
              {editingId === note.id ? (
                <div className="customer-note-edit">
                  <textarea maxLength={10000} onChange={(event) => setEditContent(event.target.value)} rows={3} value={editContent} />
                  <div>
                    <button className="button button-primary" disabled={pending} onClick={() => save(note.id, editContent)} type="button">حفظ</button>
                    <button className="button" onClick={() => setEditingId("")} type="button">إلغاء</button>
                  </div>
                </div>
              ) : (
                <>
                  <p>{note.content}</p>
                  <footer>
                    <time dateTime={note.created_at}>{formatDateTime(note.created_at)}</time>
                    {canEdit && (
                      <button type="button" onClick={() => { setEditingId(note.id); setEditContent(note.content); setError(""); }}>تعديل</button>
                    )}
                  </footer>
                </>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="customer-muted">لا توجد ملاحظات داخلية بعد.</p>
      )}
    </section>
  );
}

function formatDateTime(value: string) {
  return new Intl.DateTimeFormat("ar-SA-u-nu-latn", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}
