"use client";

import { useActionState, useState } from "react";
import "./team-manager.css";
import {
  cancelTeamInvitation,
  inviteTeamMember,
  setTeamMemberStatus,
  updateTeamMemberAccess,
  type TeamFormState,
} from "@/app/team/actions";
import {
  hasTeamPermission,
  permissionGroups,
  permissionLabel,
  teamTemplates,
  templatePermissions,
  type PermissionKey,
  type TeamActor,
  type TeamTemplate,
} from "@/lib/team/permissions";

export type TeamMemberRow = {
  user_id: string;
  role: string;
  previous_role: string | null;
  status: string;
  permissions: string[];
  full_name: string;
  job_title: string;
};

export type TeamInvitationRow = {
  id: string;
  email: string;
  full_name: string;
  template: string;
  status: string;
  expires_at: string;
  created_at: string;
};

const roleLabels: Record<string, string> = {
  owner: "مالك",
  admin: "مسؤول",
  manager: "مدير",
  member: "موظف",
  viewer: "مشاهد",
};

const templateLabels: Record<string, string> = {
  admin: "مسؤول (للمالك فقط)",
  manager: "مدير",
  sales: "مبيعات",
  purchases: "مشتريات",
  accountant: "محاسب",
  viewer: "مشاهد فقط",
  member: "موظف (إضافة وتعديل بدون حذف)",
};

const dateFormat = new Intl.DateTimeFormat("ar-SA-u-nu-latn", {
  dateStyle: "medium",
  timeZone: "Asia/Riyadh",
});

const initialState: TeamFormState = {};

function PermissionMatrix({
  selected,
  onToggle,
  actor,
  disabled,
}: {
  selected: Set<string>;
  onToggle: (key: PermissionKey) => void;
  actor: TeamActor;
  disabled: boolean;
}) {
  return (
    <div className="team-matrix">
      {permissionGroups().map((group) => (
        <fieldset className="team-matrix-group" key={group.module}>
          <legend>{group.label}</legend>
          {group.permissions.map((key) => {
            const allowed = hasTeamPermission(actor, key);
            const checked = selected.has(key);
            return (
              <label key={key}>
                <input
                  checked={checked}
                  disabled={disabled || !allowed}
                  name="permission"
                  onChange={() => onToggle(key)}
                  type="checkbox"
                  value={key}
                />
                {permissionLabel(key)}
                {!allowed && checked && (
                  // غير القابل للتغيير يبقى في الإرسال حتى لا تُسحب صلاحية دون قصد.
                  <input name="permission" type="hidden" value={key} />
                )}
              </label>
            );
          })}
        </fieldset>
      ))}
    </div>
  );
}

function toggled(current: Set<string>, key: PermissionKey) {
  const next = new Set(current);
  if (next.has(key)) next.delete(key);
  else next.add(key);
  return next;
}

function InviteForm({ actor, actorRole }: { actor: TeamActor; actorRole: string }) {
  const grantable = (template: TeamTemplate) =>
    new Set<string>(templatePermissions(template).filter((key) => hasTeamPermission(actor, key)));
  const templates = actorRole === "owner" ? (["admin", ...teamTemplates] as const) : teamTemplates;
  const [template, setTemplate] = useState<TeamTemplate>("sales");
  const [selected, setSelected] = useState(() => grantable("sales"));
  const [state, formAction, pending] = useActionState(inviteTeamMember, initialState);
  const [copied, setCopied] = useState(false);

  function chooseTemplate(value: TeamTemplate) {
    setTemplate(value);
    setSelected(grantable(value));
  }

  async function copyLink(link: string) {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  return (
    <form action={formAction} className="team-form">
      <div className="team-form-grid">
        <label>
          الاسم الكامل
          <input name="full_name" required maxLength={120} minLength={2} />
        </label>
        <label>
          البريد الإلكتروني
          <input dir="ltr" name="email" required type="email" maxLength={320} />
        </label>
        <label>
          المسمى الوظيفي
          <input name="job_title" maxLength={120} />
        </label>
        <label>
          قالب الصلاحيات
          <select
            name="template"
            onChange={(event) => chooseTemplate(event.target.value as TeamTemplate)}
            value={template}
          >
            {templates.map((value) => (
              <option key={value} value={value}>
                {templateLabels[value]}
              </option>
            ))}
          </select>
        </label>
      </div>
      <p className="muted">يمكنك تعديل الصلاحيات أدناه قبل الإرسال. لا تظهر إلا الصلاحيات التي تملكها أنت.</p>
      <PermissionMatrix
        actor={actor}
        disabled={pending}
        onToggle={(key) => setSelected((current) => toggled(current, key))}
        selected={selected}
      />
      <button className="button button-primary" disabled={pending} type="submit">
        {pending ? "جارٍ إنشاء الدعوة…" : "إنشاء دعوة"}
      </button>
      {state.error && <p className="assistant-error" role="alert">{state.error}</p>}
      {state.success && <p role="status">{state.success}</p>}
      {state.inviteLink && (
        <div className="team-invite-link">
          <input dir="ltr" readOnly value={state.inviteLink} onFocus={(event) => event.currentTarget.select()} />
          <button className="button" onClick={() => void copyLink(state.inviteLink!)} type="button">
            {copied ? "تم النسخ" : "نسخ الرابط"}
          </button>
        </div>
      )}
    </form>
  );
}

function MemberCard({
  member,
  actor,
  actorRole,
  actorUserId,
  canManage,
}: {
  member: TeamMemberRow;
  actor: TeamActor;
  actorRole: string;
  actorUserId: string;
  canManage: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const [selected, setSelected] = useState(() => new Set(member.permissions));
  const [accessState, accessAction, accessPending] = useActionState(updateTeamMemberAccess, initialState);
  const [statusState, statusAction, statusPending] = useActionState(setTeamMemberStatus, initialState);

  const effectiveRole = member.status === "active" ? member.role : member.previous_role ?? "member";
  const isSelf = member.user_id === actorUserId;
  const locked = isSelf || effectiveRole === "owner" || (effectiveRole === "admin" && actorRole !== "owner");
  const editable = canManage && !locked;
  const isActive = member.status === "active";

  return (
    <article className="team-member-card">
      <header>
        <div>
          <strong>{member.full_name || "عضو"}</strong>
          <span className="muted">
            {roleLabels[effectiveRole] ?? effectiveRole}
            {member.job_title ? ` · ${member.job_title}` : ""}
            {isSelf ? " · أنت" : ""}
          </span>
        </div>
        <span className={`team-status team-status-${member.status}`}>
          {isActive ? "نشط" : "معطل"}
        </span>
      </header>

      {editable && (
        <div className="team-member-actions">
          <button className="button" onClick={() => setEditing((value) => !value)} type="button">
            {editing ? "إغلاق" : "تعديل الصلاحيات"}
          </button>
          {isActive ? (
            <button
              className="button"
              disabled={statusPending}
              name="status"
              onClick={(event) => {
                if (!window.confirm("تعطيل الحساب يمنع العضو من الوصول فورًا. هل تريد المتابعة؟")) event.preventDefault();
              }}
              form={`status-${member.user_id}`}
              type="submit"
              value="disabled"
            >
              تعطيل
            </button>
          ) : (
            <button
              className="button"
              disabled={statusPending}
              form={`status-${member.user_id}`}
              name="status"
              onClick={(event) => {
                if (!window.confirm("إعادة تفعيل الحساب ستعيد صلاحيات الدور السابق. هل تريد المتابعة؟")) event.preventDefault();
              }}
              type="submit"
              value="active"
            >
              تفعيل
            </button>
          )}
          <button
            className="button button-danger"
            disabled={statusPending}
            form={`status-${member.user_id}`}
            name="status"
            onClick={(event) => {
              if (!window.confirm("إنهاء العضوية يسحب الوصول نهائيًا، ولا تُحذف السجلات والعمليات السابقة. هل تريد المتابعة؟")) event.preventDefault();
            }}
            type="submit"
            value="removed"
          >
            إنهاء العضوية
          </button>
          <form action={statusAction} hidden id={`status-${member.user_id}`}>
            <input name="user_id" type="hidden" value={member.user_id} />
          </form>
        </div>
      )}

      {statusState.error && <p className="assistant-error" role="alert">{statusState.error}</p>}
      {statusState.success && <p role="status">{statusState.success}</p>}

      {editing && editable && (
        <form action={accessAction} className="team-form">
          <input name="user_id" type="hidden" value={member.user_id} />
          <label>
            المسمى الوظيفي
            <input defaultValue={member.job_title} maxLength={120} name="job_title" />
          </label>
          <PermissionMatrix
            actor={actor}
            disabled={accessPending}
            onToggle={(key) => setSelected((current) => toggled(current, key))}
            selected={selected}
          />
          <button className="button button-primary" disabled={accessPending} type="submit">
            {accessPending ? "جارٍ الحفظ…" : "حفظ الصلاحيات"}
          </button>
          {accessState.error && <p className="assistant-error" role="alert">{accessState.error}</p>}
          {accessState.success && <p role="status">{accessState.success}</p>}
        </form>
      )}
    </article>
  );
}

// now: وقت الطلب يحدده الخادم ويُمرَّر كخاصية، فيتطابق الـ HTML المُصيَّر مع الوقت المستخدم في المتصفح.
export function TeamManager({
  members,
  invitations,
  actorRole,
  actorPermissions,
  actorUserId,
  now,
}: {
  members: TeamMemberRow[];
  invitations: TeamInvitationRow[];
  actorRole: string;
  actorPermissions: string[];
  actorUserId: string;
  now: number;
}) {
  const actor: TeamActor = { role: actorRole, permissions: actorPermissions };
  const canManage = hasTeamPermission(actor, "team.manage");
  const [cancelState, cancelAction, cancelPending] = useActionState(cancelTeamInvitation, initialState);

  return (
    <div className="team-manager">
      {canManage && (
        <section className="team-section">
          <h3>دعوة موظف جديد</h3>
          <p className="muted">
            يرسل النظام رسالة تفعيل إلى بريد الموظف. يفتح الموظف الرسالة ويؤكد الدعوة بالبريد نفسه؛ وإذا تعذر الإرسال يظهر لك رابط بديل. صلاحية الدعوة 7 أيام وتُستخدم مرة واحدة.
          </p>
          <InviteForm actor={actor} actorRole={actorRole} />
        </section>
      )}

      <section className="team-section">
        <h3>الموظفون</h3>
        {members.length ? (
          members.map((member) => (
            <MemberCard
              actor={actor}
              actorRole={actorRole}
              actorUserId={actorUserId}
              canManage={canManage}
              key={member.user_id}
              member={member}
            />
          ))
        ) : (
          <p className="muted">لا يوجد موظفون بعد.</p>
        )}
      </section>

      <section className="team-section">
        <h3>الدعوات</h3>
        {/* حالة الإلغاء تُعرض هنا لا داخل البطاقة، لأن البطاقة تختفي بعد نجاح الإلغاء. */}
        {cancelState.error && <p className="assistant-error" role="alert">{cancelState.error}</p>}
        {cancelState.success && <p role="status">{cancelState.success}</p>}
        {invitations.length ? (
          invitations.map((invitation) => {
            const expired = new Date(invitation.expires_at).getTime() < now;
            return (
              <InvitationRowItem
                action={cancelAction}
                canManage={canManage}
                expired={expired}
                invitation={invitation}
                key={invitation.id}
                pending={cancelPending}
              />
            );
          })
        ) : (
          <p className="muted">لا توجد دعوات معلّقة.</p>
        )}
      </section>
    </div>
  );
}

function InvitationRowItem({
  invitation,
  expired,
  canManage,
  action,
  pending,
}: {
  invitation: TeamInvitationRow;
  expired: boolean;
  canManage: boolean;
  action: (formData: FormData) => void;
  pending: boolean;
}) {
  return (
    <article className="team-member-card">
      <header>
        <div>
          <strong>{invitation.full_name}</strong>
          <span className="muted" dir="ltr">{invitation.email}</span>
          <span className="muted">
            {templateLabels[invitation.template] ?? invitation.template} · تنتهي {dateFormat.format(new Date(invitation.expires_at))}
          </span>
        </div>
        <span className={`team-status ${expired ? "team-status-expired" : "team-status-pending"}`}>
          {expired ? "منتهية" : "بانتظار القبول"}
        </span>
      </header>
      {canManage && (
        <form action={action} className="team-member-actions">
          <input name="invitation_id" type="hidden" value={invitation.id} />
          <button className="button" disabled={pending} type="submit">
            إلغاء الدعوة
          </button>
        </form>
      )}
    </article>
  );
}
