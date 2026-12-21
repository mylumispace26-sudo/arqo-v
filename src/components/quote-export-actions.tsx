"use client";

import { Download, Mail, MessageCircle, Printer } from "lucide-react";
import { useState } from "react";

// خيارات ما بعد التصدير. لا يُرسل شيء تلقائيًا: كل زر يفتح التطبيق المناسب ليرسل المستخدم بنفسه.
// واتساب والبريد لا يقبلان مرفقًا من الرابط، لذلك تُرسل الرسالة مع رابط العرض؛ الملف يُحفظ بالزر الأول.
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
  // الملف يُولَّد من السيرفر من الصفحة نفسها، فيطابق المعاينة حرفيًا.
  const pdfHref = `/quotes/${encodeURIComponent(quoteId)}/pdf?number=${encodeURIComponent(quoteNumber)}`;
  const [printing, setPrinting] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [exportError, setExportError] = useState("");

  // ينزل الملف مباشرة باسم العرض، بدون فتح نافذة الطباعة. عند الفشل تظهر رسالة الخطأ بدل ملف خاطئ.
  async function downloadPdf() {
    setDownloading(true);
    setExportError("");
    try {
      const response = await fetch(pdfHref);
      if (!response.ok) {
        const data = (await response.json().catch(() => null)) as { error?: string } | null;
        setExportError(data?.error ?? "تعذر تنزيل الملف، حاول مرة أخرى.");
        return;
      }
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement("a");
      link.href = url;
      link.download = `عرض-سعر-${quoteNumber.replace(/[\\/:*?"<>|\s]+/g, "-")}.pdf`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch {
      setExportError("تعذر تنزيل الملف، حاول مرة أخرى.");
    } finally {
      setDownloading(false);
    }
  }

  // الطباعة تستخدم الملف نفسه المولَّد من السيرفر، فتطابق التنزيل والمعاينة.
  async function printPdf() {
    setPrinting(true);
    setExportError("");
    try {
      const response = await fetch(pdfHref);
      if (!response.ok) {
        const data = (await response.json().catch(() => null)) as { error?: string } | null;
        setExportError(data?.error ?? "تعذر تجهيز الطباعة، حاول مرة أخرى.");
        return;
      }
      const url = URL.createObjectURL(await response.blob());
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
    } catch {
      setExportError("تعذر تجهيز الطباعة، حاول مرة أخرى.");
    } finally {
      setPrinting(false);
    }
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
        disabled={printing}
        onClick={printPdf}
        type="button"
      >
        <Printer size={16} aria-hidden="true" />
        <span>{printing ? "جارٍ تجهيز الطباعة..." : "طباعة"}</span>
      </button>
      {exportError && <p className="form-message" role="alert">{exportError}</p>}
      <button className="button button-primary quote-export-button" disabled={downloading} onClick={downloadPdf} type="button">
        <Download size={16} aria-hidden="true" />
        <span>{downloading ? "جارٍ تجهيز الملف..." : "تنزيل PDF"}</span>
      </button>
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
