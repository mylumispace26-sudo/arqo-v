"use client";

import { useRef, useState, type DragEvent } from "react";
import { useRouter } from "next/navigation";
import { uploadProductImportFile, type ImportResult } from "@/app/products/import/actions";
import { MAX_PDF_BYTES, MAX_FILES_PER_JOB } from "@/lib/product-import/file-rules.ts";

type StagedStatus = "queued" | "working" | "done" | "error";
type Staged = { id: string; file: File; status: StagedStatus; message: string };

function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} بايت`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} كيلوبايت`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} ميغابايت`;
}

export function ProductImportUpload({ jobId, existingFiles }: { jobId: string; existingFiles: number }) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [staged, setStaged] = useState<Staged[]>([]);
  const [running, setRunning] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const remainingSlots = Math.max(0, MAX_FILES_PER_JOB - existingFiles - staged.length);

  function addFiles(list: FileList | File[]) {
    const accepted: Staged[] = [];
    const rejected: string[] = [];
    for (const file of Array.from(list)) {
      if (accepted.length >= remainingSlots) {
        rejected.push(`${file.name}: تجاوز الحد المسموح للعملية`);
        continue;
      }
      if (!/\.pdf$/i.test(file.name)) {
        rejected.push(`${file.name}: ليس ملف PDF`);
        continue;
      }
      if (file.size > MAX_PDF_BYTES) {
        rejected.push(`${file.name}: يتجاوز 25 ميغابايت`);
        continue;
      }
      accepted.push({ id: crypto.randomUUID(), file, status: "queued", message: "بانتظار المعالجة" });
    }
    if (accepted.length) setStaged((current) => [...current, ...accepted]);
    setNotice(rejected.length ? rejected.join(" • ") : null);
  }

  function onDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragging(false);
    if (!running && event.dataTransfer.files.length) addFiles(event.dataTransfer.files);
  }

  function update(id: string, patch: Partial<Staged>) {
    setStaged((current) => current.map((item) => (item.id === id ? { ...item, ...patch } : item)));
  }

  // المعالجة تتم ملفًا تلو الآخر: كل ملف يُرفع ويُستخرج، ويظهر تقدمه. فشل ملف لا يوقف البقية.
  async function processAll() {
    setRunning(true);
    setNotice(null);
    for (const item of staged) {
      if (item.status !== "queued") continue;
      update(item.id, { status: "working", message: "جارٍ الرفع والاستخراج…" });
      const formData = new FormData();
      formData.append("file", item.file);
      const result: ImportResult = await uploadProductImportFile(jobId, formData);
      if (result.error) {
        update(item.id, { status: "error", message: result.error });
      } else {
        const reasons = result.reasons?.length ? ` — ${result.reasons.join("؛ ")}` : "";
        update(item.id, {
          status: "done",
          message: `تم استخراج ${result.itemCount ?? 0} بند${result.scannedPages ? ` (${result.scannedPages} صفحة ممسوحة)` : ""}${reasons}`,
        });
      }
    }
    setRunning(false);
    // تبقى نتيجة كل ملف ظاهرة حتى يراها المستخدم؛ الملفات المعالجة لا تُعاد معالجتها.
    router.refresh();
  }

  function removeQueued(item: Staged) {
    setStaged((current) => current.filter((existing) => existing.id !== item.id));
  }

  return (
    <section className="product-import-upload">
      <div
        className={`product-import-drop${dragging ? " is-dragging" : ""}`}
        onDragOver={(event) => {
          event.preventDefault();
          if (!running) setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
        role="button"
        tabIndex={0}
        onClick={() => !running && inputRef.current?.click()}
        onKeyDown={(event) => {
          if ((event.key === "Enter" || event.key === " ") && !running) inputRef.current?.click();
        }}
      >
        <strong>اسحب ملفات PDF هنا أو اضغط للاختيار</strong>
        <span className="muted">حتى {remainingSlots} ملف إضافي، كل ملف حتى 25 ميغابايت، وحتى 300 صفحة.</span>
        <input
          accept="application/pdf,.pdf"
          hidden
          multiple
          onChange={(event) => {
            if (event.target.files) addFiles(event.target.files);
            event.target.value = "";
          }}
          ref={inputRef}
          type="file"
        />
      </div>

      {notice && <p className="assistant-error" role="alert">{notice}</p>}

      {staged.length > 0 && (
        <ul className="product-import-staged">
          {staged.map((item) => (
            <li className={`is-${item.status}`} key={item.id}>
              <div>
                <strong>{item.file.name}</strong>
                <span className="muted"> {formatBytes(item.file.size)}</span>
              </div>
              <span className="product-import-status">{item.message}</span>
              {item.status === "queued" && !running && (
                <button className="button" onClick={() => removeQueued(item)} type="button">حذف من الجلسة</button>
              )}
            </li>
          ))}
        </ul>
      )}

      {staged.some((item) => item.status === "queued") && (
        <button className="button button-primary" disabled={running} onClick={processAll} type="button">
          {running ? "جارٍ المعالجة…" : "معالجة الملفات"}
        </button>
      )}
    </section>
  );
}

