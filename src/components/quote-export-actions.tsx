"use client";

import { Download, Mail, MessageCircle, Printer } from "lucide-react";
import { useState } from "react";

// خيارات ما بعد التصدير. لا يُرسل شيء تلقائيًا: كل زر يفتح التطبيق المناسب ليرسل المستخدم بنفسه.
// واتساب والبريد لا يقبلان مرفقًا من الرابط، لذلك تُرسل الرسالة مع رابط العرض؛ الملف يُحفظ بزر التنزيل.

type PdfResult = { blob: Blob } | { error: string };

// يجلب ملف العرض من السيرفر (هو نفسه للتنزيل والطباعة)، ويعيد رسالة الخطأ من السيرفر عند الفشل.
async function fetchQuotePdf(href: string): Promise<PdfResult> {
  try {
    const response = await fetch(href, { credentials: "same-origin" });
    if (!response.ok) {
      const data = (await response.json().catch(() => null)) as { error?: string } | null;
      return { error: data?.error ?? "تعذر تجهيز الملف، حاول مرة أخرى." };
    }
    return { blob: await response.blob() };
  } catch {
    return { error: "تعذر الاتصال بالسيرفر، تحقق من الإنترنت وحاول مرة أخرى." };
  }
}

// يحفظ الملف على الجهاز باسم العرض.
function saveBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

// يفتح نافذة الطباعة للملف نفسه، فتطابق الطباعة ملف التنزيل.
function printBlob(blob: Blob) {
  const url = URL.createObjectURL(blob);
  const frame = document.createElement("iframe");
  frame.setAttribute("aria-hidden", "true");
  frame.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;";
  frame.onload = () => {
    frame.contentWindow?.focus();
    frame.contentWindow?.print();
    window.setTimeout(() => {
      frame.remove();
      URL.revokeObjectURL(url);
    }, 60_000);
  };
  frame.src = url;
  document.body.appendChild(frame);
}

export function QuoteExportActions({
  quoteId,
  quoteNumber,
  customerName,
  customerEmail,
  customerPhone,
}: {
  quoteId: string;
  quoteNumber: string;
  customerName: string;
  customerEmail: string;
  customerPhone: string;
}) {
  const pdfPath = `/quotes/${encodeURIComponent(quoteId)}/pdf`;
  const pdfHref = `${pdfPath}?number=${encodeURIComponent(quoteNumber)}`;
  const fileName = `عرض-سعر-${quoteNumber.replace(/[\\/:*?"<>|\s]+/g, "-")}.pdf`;

  const [busy, setBusy] = useState<"download" | "print" | null>(null);
  const [error, setError] = useState("");

  async function run(action: "download" | "print") {
    setBusy(action);
    setError("");
    const result = await fetchQuotePdf(pdfHref);
    setBusy(null);
    if ("error" in result) {
      setError(result.error);
      return;
    }
    if (action === "download") saveBlob(result.blob, fileName);
    else printBlob(result.blob);
  }

  function message() {
    const link = window.location.href;
    return `عرض سعر رقم ${quoteNumber}${customerName ? ` للعميل ${customerName}` : ""}\n${link}`;
  }

  function sendWhatsApp() {
    const phone = whatsappNumber(customerPhone);
    const base = phone ? `https://wa.me/${phone}` : "https://wa.me/";
    window.open(`${base}?text=${encodeURIComponent(message())}`, "_blank", "noopener,noreferrer");
  }

  function sendEmail() {
    const subject = `عرض سعر رقم ${quoteNumber}`;
    const to = customerEmail ? encodeURIComponent(customerEmail) : "";
    window.location.href = `mailto:${to}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(message())}`;
  }

  return (
    <div className="quote-export-group" role="group" aria-label="خيارات العرض بعد التصدير">
      <button
        className="button quote-export-button"
        disabled={busy !== null}
        onClick={() => run("print")}
        type="button"
      >
        <Printer size={16} aria-hidden="true" />
        <span>{busy === "print" ? "جارٍ تجهيز الطباعة..." : "طباعة"}</span>
      </button>
      <button
        className="button button-primary quote-export-button"
        disabled={busy !== null}
        onClick={() => run("download")}
        type="button"
      >
        <Download size={16} aria-hidden="true" />
        <span>{busy === "download" ? "جارٍ تجهيز الملف..." : "تنزيل PDF"}</span>
      </button>
      {error && (
        <p className="form-message" role="alert">
          {error}{" "}
          <a href={pdfHref} target="_blank" rel="noopener noreferrer">فتح الملف في تبويب جديد</a>
        </p>
      )}
      <button className="button quote-export-button" onClick={sendWhatsApp} type="button">
        <MessageCircle size={16} aria-hidden="true" />
        <span>إرسال عبر واتساب</span>
      </button>
      <button className="button quote-export-button" onClick={sendEmail} type="button">
        <Mail size={16} aria-hidden="true" />
        <span>إرسال عبر الإيميل</span>
      </button>
    </div>
  );
}

// يحوّل رقم الجوال إلى صيغة واتساب الدولية (مثال: 05xxxxxxxx تصبح 9665xxxxxxxx).
function whatsappNumber(raw: string) {
  let digits = raw.replace(/\D/g, "");
  if (digits.startsWith("00")) digits = digits.slice(2);
  else if (digits.startsWith("0")) digits = `966${digits.slice(1)}`;
  return digits.length >= 8 ? digits : "";
}
