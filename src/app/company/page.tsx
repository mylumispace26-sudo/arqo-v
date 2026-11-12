import Link from "next/link";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import {
  CreateOrganizationForm,
} from "@/components/create-organization-form";
import { CompanyBankDetailsForm } from "@/components/company-bank-form";
import { TeamManager, type TeamInvitationRow, type TeamMemberRow } from "@/components/team-manager";
import { getQuoteWorkspace, isQuotesSchemaMissing } from "@/lib/quotes/server";
import { hasTeamPermission } from "@/lib/team/permissions";
import { teamFeaturesAvailable, teamUnavailableMessage } from "@/lib/team/availability";

export const instant = false;

// وقت الطلب: يتطلب connection() حتى لا يُصيَّر الاستدعاء مسبقًا بوقت ثابت.
async function currentRequestTime() {
  await connection();
  return Date.now();
}

export default async function CompanyProfilePage() {
  const requestTime = await currentRequestTime();
  const context = await getQuoteWorkspace();
  const actor = { role: context.role, permissions: context.permissions };
  const canViewTeam = teamFeaturesAvailable && hasTeamPermission(actor, "team.view");
  let members: TeamMemberRow[] = [];
  let invitations: TeamInvitationRow[] = [];
  if (canViewTeam) {
    const [membersResult, invitationsResult] = await Promise.all([
      context.supabase
        .from("org_memberships")
        .select("user_id, role, previous_role, status, permissions, full_name, job_title, created_at")
        .eq("organization_id", context.organizationId)
        .neq("status", "removed")
        .order("created_at"),
      context.supabase
        .from("organization_invitations")
        .select("id, email, full_name, template, status, expires_at, created_at")
        .eq("organization_id", context.organizationId)
        .eq("status", "pending")
        .order("created_at", { ascending: false }),
    ]);
    // قبل تطبيق migration الفريق لا توجد الأعمدة والجدول: نعرض قسمًا فارغًا بدل إسقاط الصفحة.
    if (membersResult.error && !isQuotesSchemaMissing(membersResult.error)) {
      throw new Error(`تعذر تحميل أعضاء الفريق: ${membersResult.error.message}`);
    }
    if (invitationsResult.error && !isQuotesSchemaMissing(invitationsResult.error)) {
      throw new Error(`تعذر تحميل دعوات الفريق: ${invitationsResult.error.message}`);
    }
    members = membersResult.error ? [] : ((membersResult.data ?? []) as TeamMemberRow[]);
    invitations = invitationsResult.error ? [] : ((invitationsResult.data ?? []) as TeamInvitationRow[]);
  }
  const { data: company, error } = await context.supabase
    .from("organizations")
    .select(
      "id, name, trade_name, logo_url, business_type, business_description, country, city, address, contact_phone, contact_email, website, tax_number, commercial_registration, national_address, currency_code, document_language, timezone",
    )
    .eq("id", context.organizationId)
    .maybeSingle();

  if (error) {
    throw new Error(`تعذر تحميل بيانات الشركة: ${error.message}`);
  }
  if (!company) redirect("/");

  const { data: bankData, error: bankError } = await context.supabase
    .from("organizations")
    .select("bank_name, bank_account_name, bank_account_number, bank_iban")
    .eq("id", context.organizationId)
    .maybeSingle();
  if (bankError) {
    throw new Error(`تعذر تحميل البيانات البنكية للشركة: ${bankError.message}`);
  }
  const canManage = context.role === "owner" || context.permissions.includes("company.manage");

  return (
    <main className="account-page">
      <header className="account-page-header">
        <Link className="brand auth-brand" href="/">
          <span className="brand-mark">A</span>
          <span>
            <strong>ARQO V</strong>
            <small>BUSINESS PLATFORM</small>
          </span>
        </Link>
        <div className="account-header-actions">
          <Link className="text-button" href="/profile">
            ملفي الشخصي
          </Link>
          <Link className="button account-back-button" href="/">
            <span aria-hidden="true">→</span> العودة إلى لوحة التحكم
          </Link>
        </div>
      </header>

      <div className="account-page-content">
        <div className="account-page-title">
          <p className="eyebrow">إعدادات الشركة</p>
          <h1>ملف الشركة</h1>
          <p className="muted">
            ملف واحد مرتبط بحسابك. تعديل البيانات هنا ينعكس على عروض الأسعار ومستندات النظام.
          </p>
        </div>
        <section className="account-card company-account-card">
          <CreateOrganizationForm
            canManage={canManage}
            company={company}
          />
        </section>
        <section className="account-card">
          <div className="account-section-heading">
            <div>
              <p className="eyebrow">عروض الأسعار</p>
              <h2>البيانات البنكية للتحويل</h2>
            </div>
          </div>
          <p className="muted">
            تظهر في قسم &quot;البيانات البنكية للتحويل&quot; في جميع عروض أسعار الشركة. المسودات الحالية تتحدث عند إعادة حفظها.
          </p>
          <CompanyBankDetailsForm
            bankAccountName={bankData?.bank_account_name ?? ""}
            bankAccountNumber={bankData?.bank_account_number ?? ""}
            bankIban={bankData?.bank_iban ?? ""}
            bankName={bankData?.bank_name ?? ""}
            canManage={canManage}
          />
        </section>
        {!teamFeaturesAvailable && hasTeamPermission(actor, "team.view") && (
          <section className="account-card" id="team">
            <div className="account-section-heading">
              <div>
                <p className="eyebrow">الموظفون</p>
                <h2>إدارة الموظفين والصلاحيات</h2>
              </div>
            </div>
            <p className="form-message" role="status">{teamUnavailableMessage}</p>
          </section>
        )}
        {canViewTeam && (
          <section className="account-card">
            <div className="account-section-heading">
              <div>
                <p className="eyebrow">الموظفون</p>
                <h2>إدارة الموظفين والصلاحيات</h2>
              </div>
            </div>
            <TeamManager
              actorPermissions={context.permissions}
              actorRole={context.role}
              actorUserId={context.user.id}
              invitations={invitations}
              members={members}
              now={requestTime}
            />
          </section>
        )}
        {!canManage && (
          <p className="account-readonly-note">
            لديك صلاحية عرض بيانات الشركة فقط. اطلب من المالك أو المدير إجراء التعديلات.
          </p>
        )}
      </div>
    </main>
  );
}
