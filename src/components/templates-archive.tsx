"use client";

import { useMemo, useState } from "react";

export type ArchiveRecord = {
  id: string;
  type: string;
  number: string;
  date: string;
  customer: string;
  detail: string;
  createdAt: string;
};

const types = ["سند قبض", "محضر استلام", "خطاب ضمان"] as const;

function csvCell(value: string) {
  return `"${value.replace(/"/g, '""')}"`;
}

export function TemplatesArchive({ records }: { records: ArchiveRecord[] }) {
  const [type, setType] = useState("");
  const visible = useMemo(() => (type ? records.filter((record) => record.type === type) : records), [records, type]);

  function exportCsv() {
    const header = ["النوع", "الرقم", "التاريخ", "العميل", "التفاصيل", "تاريخ الحفظ"];
    const lines = visible.map((record) =>
      [record.type, record.number, record.date, record.customer, record.detail, record.createdAt.slice(0, 16).replace("T", " ")]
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
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
