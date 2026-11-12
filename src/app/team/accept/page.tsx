import Link from "next/link";
import { connection } from "next/server";
import { AcceptInvitationForm } from "@/components/accept-invitation-form";
import { teamFeaturesAvailable, teamUnavailableMessage } from "@/lib/team/availability";
import { createClient } from "@/lib/supabase/server";

export const instant = false;

export default async function AcceptInvitationPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string }>;
}) {
  // الرابط يحمل رمزًا خاصًا بكل دعوة، فلا يُصيَّر مسبقًا.
  await connection();
  const { token = "" } = await searchParams;
  // لا نستخدم getQuoteWorkspace هنا: المدعو ليست له عضوية بعد، وتلك الدالة تعيد التوجيه عند غيابها.
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  return (
    <main className="account-page">
      <div className="account-page-content">
        <div className="account-page-title">
          <p className="eyebrow">دعوة للانضمام</p>
          <h1>قبول دعوة الشركة</h1>
        </div>
        <section className="account-card">
          {!teamFeaturesAvailable ? (
            <p className="form-message" role="status">{teamUnavailableMessage}</p>
          ) : !token ? (
            <p>رابط الدعوة غير مكتمل. افتح الرابط الذي أرسله لك مسؤول الشركة.</p>
          ) : !user ? (
            <>
              <p>سجّل الدخول بالبريد الإلكتروني الذي أُرسلت له الدعوة، ثم افتح الرابط مرة أخرى.</p>
              <Link className="button button-primary" href="/login">تسجيل الدخول</Link>
            </>
          ) : (
            <>
              <p>سيتم ربط حسابك بالشركة بالصلاحيات المحددة في الدعوة. الدعوة تعمل لمرة واحدة فقط.</p>
              <AcceptInvitationForm token={token} />
            </>
          )}
        </section>
      </div>
    </main>
  );
}
