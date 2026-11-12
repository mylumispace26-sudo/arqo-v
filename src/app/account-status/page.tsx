import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

export const instant = false;

// صفحة العضو المعطل. لا تستخدم getQuoteWorkspace لأنها تعيد التوجيه إلى هنا نفسها.
export default async function AccountStatusPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  return (
    <main className="account-page">
      <div className="account-page-content">
        <div className="account-page-title">
          <p className="eyebrow">حالة الحساب</p>
          <h1>حسابك معطل</h1>
        </div>
        <section className="account-card">
          <p>
            تم تعطيل وصولك إلى شركة في ARQO V. لن تظهر بيانات الشركة حتى يعيد مالك الشركة أو المسؤول تفعيل حسابك.
          </p>
          <p className="muted">لم تُحذف أي من سجلاتك أو عملياتك السابقة.</p>
          <div className="account-header-actions">
            <Link className="button" href="/login">تسجيل الدخول بحساب آخر</Link>
            <form action="/auth/signout" method="post">
              <button className="button button-primary" type="submit">تسجيل الخروج</button>
            </form>
          </div>
        </section>
      </div>
    </main>
  );
}
