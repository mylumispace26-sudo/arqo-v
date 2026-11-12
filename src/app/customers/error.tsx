"use client";

export default function CustomersError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <main className="quote-setup-message">
      <span className="quote-empty-icon">!</span>
      <h1>تعذر تحميل بيانات العملاء</h1>
      <p>حدث خطأ أثناء تحميل بيانات الشركة. حاول مرة أخرى، وإذا استمر الخطأ تواصل مع مسؤول النظام.</p>
      <button className="button button-primary" onClick={reset} type="button">إعادة المحاولة</button>
    </main>
  );
}
