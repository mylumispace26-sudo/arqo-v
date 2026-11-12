// تحميل عضوية المستخدم مع توافق مع قاعدة لم تُطبَّق عليها migration الفريق بعد.
// إذا غاب عمود status أو permissions، تُقرأ العضوية بالأعمدة القديمة، ويُعتبر الصف نشطًا،
// وتُشتق الصلاحيات من الدور بالقوالب نفسها التي تضعها migration الفريق.
// بعد تطبيق 202611050002 يُستخدم المسار الكامل تلقائيًا.

export type MembershipRow = {
  organization_id: string;
  role: string;
  status: string;
  permissions: string[];
  organizations: { name: string } | { name: string }[] | null;
};

type QueryError = { code?: string; message?: string };
type MembershipResult =
  | { error: QueryError; data?: undefined }
  | { error?: undefined; data: MembershipRow | null; legacySchema: boolean };

// الدالة تستقبل عميل Supabase بشكل مرن حتى تبقى قابلة للاختبار بدون الاعتماد على المكتبة.
export async function loadMembership(
  supabase: { from: (table: string) => any }, // eslint-disable-line @typescript-eslint/no-explicit-any
  userId: string,
  legacyPermissions: (role: string) => string[],
): Promise<MembershipResult> {
  const full = await supabase
    .from("org_memberships")
    .select("organization_id, role, status, permissions, organizations(name)")
    .eq("user_id", userId)
    .maybeSingle();
  if (!full.error) return { data: (full.data ?? null) as MembershipRow | null, legacySchema: false };
  if (!isMissingColumnError(full.error)) return { error: full.error };

  const legacy = await supabase
    .from("org_memberships")
    .select("organization_id, role, organizations(name)")
    .eq("user_id", userId)
    .maybeSingle();
  if (legacy.error) return { error: legacy.error };
  if (!legacy.data) return { data: null, legacySchema: true };

  return {
    data: {
      ...legacy.data,
      status: "active",
      permissions: legacyPermissions(legacy.data.role),
    } as MembershipRow,
    legacySchema: true,
  };
}

export function isMissingColumnError(error: QueryError) {
  return error.code === "42703" || /column .* does not exist/i.test(error.message ?? "");
}
