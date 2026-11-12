"use client";

import { useActionState, useState } from "react";
import {
  changeOwnPassword,
  requestEmailChange,
  updateOwnProfile,
  type FormState,
} from "@/app/actions";
import { createClient } from "@/lib/supabase/client";

const initialState: FormState = {};

export function PersonalProfileForm({
  fullName,
  avatarPath,
  avatarUrl,
}: {
  fullName: string;
  avatarPath: string;
  avatarUrl: string;
}) {
  const [state, formAction, pending] = useActionState(
    updateOwnProfile,
    initialState,
  );
  const [savedAvatarPath, setSavedAvatarPath] = useState(avatarPath);
  const [previewUrl, setPreviewUrl] = useState(avatarUrl);
  const [uploadError, setUploadError] = useState("");
  const [uploading, setUploading] = useState(false);

  async function uploadAvatar(file: File | undefined) {
    setUploadError("");
    if (!file) return;
    if (
      !["image/jpeg", "image/png", "image/webp"].includes(file.type) ||
      file.size > 5 * 1024 * 1024
    ) {
      setUploadError("اختر صورة PNG أو JPG أو WebP بحجم لا يتجاوز 5 ميغابايت.");
      return;
    }

    setUploading(true);
    const supabase = createClient();
    const { data: userData, error: userError } = await supabase.auth.getUser();
    if (userError || !userData.user) {
      setUploading(false);
      setUploadError("انتهت الجلسة. سجّل الدخول مجددًا ثم حاول.");
      return;
    }

    const path = `${userData.user.id}/avatar-${crypto.randomUUID()}`;
    const { error } = await supabase.storage
      .from("profile-avatars")
      .upload(path, file, {
        cacheControl: "3600",
        contentType: file.type,
      });
    if (error) {
      setUploading(false);
      setUploadError(`تعذر رفع الصورة الشخصية: ${error.message}`);
      return;
    }

    const { data: signedUrl, error: signedUrlError } =
      await supabase.storage
        .from("profile-avatars")
        .createSignedUrl(path, 3600);
    setUploading(false);
    if (signedUrlError) {
      setUploadError(`تعذر عرض الصورة المرفوعة: ${signedUrlError.message}`);
      return;
    }
    setSavedAvatarPath(path);
    setPreviewUrl(signedUrl.signedUrl);
  }

  return (
    <form action={formAction} className="account-form">
      <div className="profile-avatar-editor">
        <span
          aria-label={previewUrl ? "الصورة الشخصية" : "لا توجد صورة شخصية"}
          className="profile-avatar-preview"
          role="img"
          style={
            previewUrl ? { backgroundImage: `url("${previewUrl}")` } : undefined
          }
        >
          {!previewUrl && fullName.slice(0, 1)}
        </span>
        <label className="button button-muted profile-avatar-upload">
          رفع أو تغيير الصورة
          <input
            accept="image/png,image/jpeg,image/webp"
            disabled={uploading || pending}
            onChange={(event) => uploadAvatar(event.currentTarget.files?.[0])}
            type="file"
          />
        </label>
        <span className="muted">حتى 5 ميغابايت</span>
      </div>
      <input name="avatar_path" type="hidden" value={savedAvatarPath} />
      <label>
        الاسم الكامل
        <input
          autoComplete="name"
          defaultValue={fullName}
          maxLength={120}
          minLength={2}
          name="full_name"
          required
        />
      </label>
      {uploadError && (
        <p className="form-message error" role="alert">
          {uploadError}
        </p>
      )}
      {state.error && (
        <p className="form-message error" role="alert">
          {state.error}
        </p>
      )}
      {state.success && (
        <p className="form-message success" role="status">
          {state.success}
        </p>
      )}
      <button className="button button-primary" disabled={pending || uploading}>
        {pending ? "جارٍ الحفظ..." : "حفظ البيانات الشخصية"}
      </button>
    </form>
  );
}

export function EmailChangeForm({ email }: { email: string }) {
  const [state, formAction, pending] = useActionState(
    requestEmailChange,
    initialState,
  );

  return (
    <form action={formAction} className="account-form account-security-form">
      <label>
        البريد الحالي
        <input autoComplete="email" disabled value={email} />
      </label>
      <label>
        البريد الجديد
        <input
          autoComplete="email"
          maxLength={320}
          name="email"
          required
          type="email"
        />
      </label>
      {state.error && (
        <p className="form-message error" role="alert">
          {state.error}
        </p>
      )}
      {state.success && (
        <p className="form-message success" role="status">
          {state.success}
        </p>
      )}
      <button className="button button-muted" disabled={pending}>
        {pending ? "جارٍ الإرسال..." : "إرسال رابط التحقق"}
      </button>
    </form>
  );
}

export function PasswordChangeForm() {
  const [state, formAction, pending] = useActionState(
    changeOwnPassword,
    initialState,
  );
  const [visible, setVisible] = useState(false);

  return (
    <form action={formAction} className="account-form account-security-form">
      <label>
        كلمة المرور الجديدة
        <input
          autoComplete="new-password"
          minLength={8}
          name="password"
          required
          type={visible ? "text" : "password"}
        />
      </label>
      <label>
        تأكيد كلمة المرور
        <input
          autoComplete="new-password"
          minLength={8}
          name="confirmation"
          required
          type={visible ? "text" : "password"}
        />
      </label>
      <button
        className="text-button password-visibility"
        onClick={() => setVisible((current) => !current)}
        type="button"
      >
        {visible ? "إخفاء كلمتي المرور" : "إظهار كلمتي المرور"}
      </button>
      {state.error && (
        <p className="form-message error" role="alert">
          {state.error}
        </p>
      )}
      {state.success && (
        <p className="form-message success" role="status">
          {state.success}
        </p>
      )}
      <button className="button button-muted" disabled={pending}>
        {pending ? "جارٍ التحديث..." : "تغيير كلمة المرور"}
      </button>
    </form>
  );
}
