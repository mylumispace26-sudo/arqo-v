"use client";

import { Download, Mail, MessageCircle } from "lucide-react";
import { printTemplateFrame } from "@/lib/templates/print-frame";

// خيارات ما بعد التصدير. لا يُرسل شيء تلقائيًا: كل زر يفتح التطبيق المناسب ليرسل المستخدم بنفسه.
// واتساب والبريد لا يقبلان مرفقًا من الرابط، لذلك تُرسل الرسالة مع رابط العرض؛ الملف يُحفظ بالزر الأول.
export function QuoteExportActions({
  quoteNumber,
  customerName,
  customerEmail,
  customerPhone,
}: {
  quoteNumber: string;
  customerName: string;
  customerEmail: string;
  customerPhone: string;
}) {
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
      <button className="button button-primary quote-export-button" onClick={() => printTemplateFrame(".qp-document")} type="button">
        <Download size={16} aria-hidden="true" />
        <span>حفظ ملف PDF</span>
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
