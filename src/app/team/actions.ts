"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { getQuoteWorkspace } from "@/lib/quotes/server";
import { createClient } from "@/lib/supabase/server";
import {
  hasTeamPermission,
  isPermissionKey,
  isTeamTemplate,
} from "@/lib/team/permissions";
import { teamFeaturesAvailable, teamUnavailableMessage } from "@/lib/team/availability";
import {
  createInvitationToken,
  hashInvitationToken,
  isWellFormedInvitationToken,
} from "@/lib/team/token";

export type TeamFormState = {
  error?: string;
  success?: string;
  inviteLink?: string;
  emailSent?: boolean;
};

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const invitationLifetimeMs = 7 * 24 * 60 * 60 * 1000;

function teamErrorMessage(error: { code?: string }) {
  switch (error.code) {
    case "42501":
      return "ليس لديك صلاحية لتنفيذ هذا الإجراء بهذه الصلاحيات.";
    case "P0006":
      return "لا يمكن إرسال دعوة لهذا البريد.";
    case "P0005":
      return "توجد دعوة قائمة لهذا البريد. ألغِها أولًا ثم أعد الإرسال.";
    case "P0002":
      return "العنصر المطلوب لم يعد متاحًا. حدّث الصفحة وحاول مرة أخرى.";
    case "22023":
      return "البيانات المدخلة غير صالحة.";
    default:
      return "تعذر تنفيذ العملية. حاول مرة أخرى.";
  }
}

async function requireTeamManager() {
  if (!teamFeaturesAvailable) return { error: teamUnavailableMessage } as const;
  const context = await getQuoteWorkspace();
  const actor = { role: context.role, permissions: context.permissions };
  if (!hasTeamPermission(actor, "team.manage")) {
    return { error: "ليس لديك صلاحية إدارة الفريق." } as const;
  }
  return { context } as const;
}

function readPermissions(formData: FormData) {
  return formData.getAll("permission").map(String);
}

export async function inviteTeamMember(
  _previousState: TeamFormState,
  formData: FormData,
): Promise<TeamFormState> {
  const access = await requireTeamManager();
  if ("error" in access) return { error: access.error };
  const { context } = access;

  const fullName = String(formData.get("full_name") ?? "").trim();
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const jobTitle = String(formData.get("job_title") ?? "").trim();
  const template = String(formData.get("template") ?? "");
  const permissions = readPermissions(formData);

  if (fullName.length < 2 || fullName.length > 120) {
    return { error: "الاسم يجب أن يتراوح بين حرفين و120 حرفًا." };
  }
  if (email.length > 320 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { error: "أدخل بريدًا إلكترونيًا صالحًا." };
  }
  if (jobTitle.length > 120) {
    return { error: "المسمى الوظيفي طويل جدًا." };
  }
  if (!isTeamTemplate(template)) {
    return { error: "اختر قالب الصلاحيات." };
  }
  if (template === "admin" && context.role !== "owner") {
    return { error: "المالك فقط يستطيع دعوة مسؤول." };
  }
  if (!permissions.every(isPermissionKey)) {
    return { error: "بعض الصلاحيات المختارة غير معروفة." };
  }

  const { token, tokenHash } = createInvitationToken();
  const expiresAt = new Date(Date.now() + invitationLifetimeMs).toISOString();

  const { error } = await context.supabase.rpc("create_organization_invitation", {
    target_organization_id: context.organizationId,
    invitee_email: email,
    invitee_full_name: fullName,
    invitee_job_title: jobTitle,
    invitee_template: template,
    invitee_permissions: permissions,
    invitation_token_hash: tokenHash,
    invitation_expires_at: expiresAt,
  });
  if (error) return { error: teamErrorMessage(error) };

  // R7: الرابط يُبنى من عنوان الموقع المعلن فقط، لا من ترويسة الطلب.
  const requestHeaders = await headers();
  const requestOrigin = requestHeaders.get("origin");
  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL?.trim() || requestOrigin || "https://admin.madmakvi.online";
  let inviteLink: string;
  let callbackUrl: URL;
  try {
    const baseUrl = new URL(siteUrl);
    if (baseUrl.protocol !== "https:" && baseUrl.hostname !== "localhost") throw new Error("Invalid site URL");
    inviteLink = new URL(`/team/accept?token=${encodeURIComponent(token)}`, baseUrl).toString();
    callbackUrl = new URL("/auth/callback", baseUrl);
    callbackUrl.searchParams.set("next", `/team/accept?token=${encodeURIComponent(token)}`);
  } catch {
    return { error: "تعذر تجهيز رابط الدعوة. تحقق من إعداد رابط الموقع." };
  }

  const { error: emailError } = await context.supabase.auth.signInWithOtp({
    email,
    options: {
      shouldCreateUser: true,
      emailRedirectTo: callbackUrl.toString(),
      data: { full_name: fullName },
    },
  });

  revalidatePath("/company");
  if (emailError) {
    return {
      success: `أُنشئت الدعوة، لكن تعذر إرسال رسالة التفعيل إلى ${email}. انسخ الرابط وأرسله للموظف يدويًا.`,
      inviteLink,
    };
  }
  return { success: `أُنشئت الدعوة وأُرسلت رسالة التفعيل إلى ${email}. الدعوة صالحة لمدة 7 أيام.`, emailSent: true };
}

export async function cancelTeamInvitation(
  _previousState: TeamFormState,
  formData: FormData,
): Promise<TeamFormState> {
  const access = await requireTeamManager();
  if ("error" in access) return { error: access.error };
  const invitationId = String(formData.get("invitation_id") ?? "");
  if (!uuidPattern.test(invitationId)) return { error: "الدعوة غير صالحة." };

  const { error } = await access.context.supabase.rpc("cancel_organization_invitation", {
    target_organization_id: access.context.organizationId,
    target_invitation_id: invitationId,
  });
  if (error) return { error: teamErrorMessage(error) };

  revalidatePath("/company");
  return { success: "تم إلغاء الدعوة." };
}

export async function updateTeamMemberAccess(
  _previousState: TeamFormState,
  formData: FormData,
): Promise<TeamFormState> {
  const access = await requireTeamManager();
  if ("error" in access) return { error: access.error };
  const userId = String(formData.get("user_id") ?? "");
  const jobTitle = String(formData.get("job_title") ?? "").trim();
  const permissions = readPermissions(formData);

  if (!uuidPattern.test(userId)) return { error: "العضو غير صالح." };
  if (jobTitle.length > 120) return { error: "المسمى الوظيفي طويل جدًا." };
  if (!permissions.every(isPermissionKey)) {
    return { error: "بعض الصلاحيات المختارة غير معروفة." };
  }

  const { error } = await access.context.supabase.rpc("update_organization_member_access", {
    target_organization_id: access.context.organizationId,
    target_user_id: userId,
    new_permissions: permissions,
    new_job_title: jobTitle,
  });
  if (error) return { error: teamErrorMessage(error) };

  revalidatePath("/company");
  return { success: "تم تحديث الصلاحيات." };
}

export async function setTeamMemberStatus(
  _previousState: TeamFormState,
  formData: FormData,
): Promise<TeamFormState> {
  const access = await requireTeamManager();
  if ("error" in access) return { error: access.error };
  const userId = String(formData.get("user_id") ?? "");
  const status = String(formData.get("status") ?? "");

  if (!uuidPattern.test(userId)) return { error: "العضو غير صالح." };
  if (!["active", "disabled", "removed"].includes(status)) {
    return { error: "الحالة المطلوبة غير صالحة." };
  }

  const { error } = await access.context.supabase.rpc("set_organization_member_status", {
    target_organization_id: access.context.organizationId,
    target_user_id: userId,
    new_status: status,
  });
  if (error) return { error: teamErrorMessage(error) };

  revalidatePath("/company");
  const messages: Record<string, string> = {
    active: "تم تفعيل الحساب.",
    disabled: "تم تعطيل الحساب. لن يتمكن العضو من الوصول حتى إعادة تفعيله.",
    removed: "تم إنهاء عضوية الموظف. سجلاته وعملياته السابقة محفوظة.",
  };
  return { success: messages[status] };
}

// قبول الدعوة: يعمل على حساب مسجّل الدخول فقط، ويطابق بريده بالبريد المدعو.
export async function acceptTeamInvitation(
  _previousState: TeamFormState,
  formData: FormData,
): Promise<TeamFormState> {
  if (!teamFeaturesAvailable) return { error: teamUnavailableMessage };
  const token = String(formData.get("token") ?? "");
  if (!isWellFormedInvitationToken(token)) {
    return { error: "رابط الدعوة غير صالح." };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return { error: "سجّل الدخول بالبريد المدعو ثم افتح الرابط مرة أخرى." };
  }

  const { error } = await supabase.rpc("accept_organization_invitation", {
    invitation_token_hash: hashInvitationToken(token),
  });
  if (error) {
    if (error.code === "42501") {
      return { error: "هذه الدعوة مرسلة لبريد آخر. سجّل الدخول بالبريد المدعو." };
    }
    if (error.code === "23505") {
      return { error: "حسابك عضو في شركة بالفعل." };
    }
    if (error.code === "P0002") {
      return { error: "الدعوة غير صالحة أو منتهية أو ملغاة." };
    }
    if (error.code === "P0007") {
      return { error: "هذه الدعوة لم تعد صالحة لأن مرسلها لم يعد يملك صلاحياتها. اطلب دعوة جديدة." };
    }
    return { error: "تعذر قبول الدعوة. حاول مرة أخرى." };
  }

  revalidatePath("/", "layout");
  redirect("/");
}
