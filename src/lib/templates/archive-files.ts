// حفظ نسخة PDF من كل مستند صادر في أرشيف النماذج، وفتحها لاحقًا.
// كل حفظ أو تعديل ينشئ نسخة (revision) جديدة، والنسخ السابقة تبقى كما هي.

import { A4_TEMPLATE_PAGE, captureTemplatePdf, type TemplatePage } from "@/lib/templates/print-frame";
import { createClient } from "@/lib/supabase/client";

export type ArchiveDocumentType = "receipt_voucher" | "delivery_receipt" | "warranty_letter";

const BUCKET = "template-archive";

export async function archiveTemplatePdf({
  organizationId,
  documentType,
  documentId,
  sheetSelector,
  page = A4_TEMPLATE_PAGE,
}: {
  organizationId: string;
  documentType: ArchiveDocumentType;
  documentId: string;
  sheetSelector: string;
  page?: TemplatePage;
}): Promise<{ error?: string; revision?: number }> {
  // نسخة الأرشيف تُلتقط بقواعد الشاشة (المعاينة نفسها)، لا بقواعد الطباعة التي تُفرغ الصورة.
  const pdf = await captureTemplatePdf(sheetSelector, page, false);
  if (!pdf) {
    return { error: "تعذر إنشاء ملف PDF للنموذج. تم حفظ البيانات لكن لم يُحفظ الملف في الأرشيف." };
  }

  const supabase = createClient();
  const { data: last, error: lastError } = await supabase
    .from("template_document_files")
    .select("revision")
    .eq("document_type", documentType)
    .eq("document_id", documentId)
    .order("revision", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (lastError) {
    return { error: `تعذر قراءة أرشيف المستند: ${lastError.message}` };
  }

  const revision = (last?.revision ?? 0) + 1;
  const path = `${organizationId}/${documentType}/${documentId}-r${revision}.pdf`;
  const { error: uploadError } = await supabase.storage.from(BUCKET).upload(path, pdf, {
    contentType: "application/pdf",
    upsert: false,
  });
  if (uploadError) {
    return { error: `تعذر رفع ملف PDF إلى الأرشيف: ${uploadError.message}` };
  }

  const { error: insertError } = await supabase.from("template_document_files").insert({
    organization_id: organizationId,
    document_type: documentType,
    document_id: documentId,
    revision,
    pdf_path: path,
  });
  if (insertError) {
    return { error: `تعذر تسجيل ملف PDF في الأرشيف: ${insertError.message}` };
  }

  return { revision };
}

export async function openArchivedPdf(path: string): Promise<{ url?: string; error?: string }> {
  const supabase = createClient();
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(path, 600);
  if (error || !data) {
    return { error: `تعذر فتح الملف: ${error?.message ?? "غير متاح"}` };
  }
  return { url: data.signedUrl };
}
