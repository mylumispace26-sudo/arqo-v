"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { deleteTemplateDocument, type ArchiveDocumentKey } from "@/app/templates/archive/actions";
import { openArchivedPdf } from "@/lib/templates/archive-files";

export type ArchiveRecord = {
  id: string;
  documentType: ArchiveDocumentKey;
  type: string;
  number: string;
  date: string;
  customer: string;
  detail: string;
  createdAt: string;
  pdfPath: string | null;
  revisions: number;
  editHref: string;
};

const types = ["سند قبض", "محضر استلام", "خطاب ضمان", "عقد صيانة"] as const;

function csvCell(value: string) {
  return `"${value.replace(/"/g, '""')}"`;
}

export function TemplatesArchive({ records }: { records: ArchiveRecord[] }) {
  const router = useRouter();
  const [type, setType] = useState("");
  const [openError, setOpenError] = useState("");
  const [openingId, setOpeningId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const visible = useMemo(() => (type ? records.filter((record) => record.type === type) : records), [records, type]);

  function exportCsv() {
    const header = ["النوع", "الرقم", "التاريخ", "العميل", "التفاصيل", "تاريخ الحفظ", "عدد النسخ"];
    const lines = visible.map((record) =>
      [
        record.type,
        record.number,
        record.date,
        record.customer,
        record.detail,
        record.createdAt.slice(0, 16).replace("T", " "),
        String(record.revisions),
      ]
        .map(csvCell)
        .join(","),
    );
    // BOM حتى يعرض Excel النص العربي بشكل صحيح
    const csv = "﻿" + [header.map(csvCell).join(","), ...lines].join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `أرشيف-النماذج-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  async function removeRecord(record: ArchiveRecord) {
    if (!window.confirm(`حذف ${record.type} رقم ${record.number}؟ لا يمكن التراجع عن هذا الإجراء.`)) return;
    setOpenError("");
    setDeletingId(record.id);
    const result = await deleteTemplateDocument(record.documentType, record.id);
    setDeletingId(null);
    if ("error" in result) {
      setOpenError(result.error);
      return;
    }
    router.refresh();
  }

  async function openPdf(record: ArchiveRecord) {
    if (!record.pdfPath) return;
    setOpenError("");
    setOpeningId(record.id);
    const result = await openArchivedPdf(record.pdfPath);
    setOpeningId(null);
    if (result.error || !result.url) {
      setOpenError(result.error ?? "تعذر فتح الملف.");
      return;
    }
    window.open(result.url, "_blank", "noopener");
  }

  return (
    <section>
      <div className="quote-form-grid" style={{ alignItems: "end", marginBottom: 12 }}>
        <label>
          نوع المستند
          <select onChange={(event) => setType(event.target.value)} value={type}>
            <option value="">كل المستندات ({records.length})</option>
            {types.map((value) => (
              <option key={value} value={value}>
                {value} ({records.filter((record) => record.type === value).length})
              </option>
            ))}
          </select>
        </label>
        <button className="button button-primary" disabled={visible.length === 0} onClick={exportCsv} type="button">
          تصدير إلى Excel (CSV)
        </button>
      </div>

      {openError && <p className="assistant-error" role="alert">{openError}</p>}

      {visible.length === 0 ? (
        <p className="muted">لا توجد مستندات محفوظة بعد.</p>
      ) : (
        <div style={{ overflowX: "auto" }}>
          <table className="qp-items">
            <thead>
              <tr>
                <th>النوع</th>
                <th>الرقم</th>
                <th>التاريخ</th>
                <th>العميل</th>
                <th>التفاصيل</th>
                <th>تاريخ الحفظ</th>
                <th>النسخ</th>
                <th>الإجراءات</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((record) => (
                <tr key={record.id}>
                  <td>{record.type}</td>
                  <td>{record.number}</td>
                  <td>{record.date}</td>
                  <td>{record.customer}</td>
                  <td>{record.detail}</td>
                  <td dir="ltr">{record.createdAt.slice(0, 16).replace("T", " ")}</td>
                  <td>{record.revisions}</td>
                  <td>
                    <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                      <button
                        className="button"
                        disabled={!record.pdfPath || openingId === record.id}
                        onClick={() => openPdf(record)}
                        title={record.pdfPath ? undefined : "لا توجد نسخة PDF لهذا المستند"}
                        type="button"
                      >
                        {openingId === record.id ? "جارٍ الفتح…" : "فتح"}
                      </button>
                      <Link className="button" href={record.editHref}>
                        تعديل
                      </Link>
                      <button
                        className="button"
                        disabled={deletingId === record.id}
                        onClick={() => removeRecord(record)}
                        type="button"
                      >
                        {deletingId === record.id ? "جارٍ الحذف…" : "حذف"}
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
