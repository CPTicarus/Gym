import { useState } from "react";

import BodyPhotoExampleManager from "../../components/body/BodyPhotoExampleManager.jsx";
import ChangePasswordForm from "../../components/users/ChangePasswordForm.jsx";
import MembershipStatusActions from "../../components/users/MembershipStatusActions.jsx";
import MembershipStatusBadge from "../../components/users/MembershipStatusBadge.jsx";
import { ROLE_LABELS } from "../../constants/roles.js";
import { useAuth } from "../../hooks/useAuth.js";
import { formatDate } from "../../utils/format.js";

function MembershipStatus({ user }) {
  return (
    <section className="card form-card" aria-labelledby="membership-title">
      <h2 className="plan-section-title" id="membership-title">عضویت ماهانه</h2>
      <p className="mt-2">
        <MembershipStatusBadge member={user} />
      </p>
      {(user.membership_start_date || user.membership_end_date) && (
        <dl className="detail-grid mt-3">
          {user.membership_start_date && (
            <div>
              <dt className="detail-label">تاریخ شروع</dt>
              <dd className="detail-value"><bdi>{formatDate(user.membership_start_date)}</bdi></dd>
            </div>
          )}
          {user.membership_end_date && (
            <div>
              <dt className="detail-label">تاریخ پایان</dt>
              <dd className="detail-value"><bdi>{formatDate(user.membership_end_date)}</bdi></dd>
            </div>
          )}
        </dl>
      )}
      {user.member_access_locked && (
        <p className="mt-3">با فعال شدن عضویت، بخش‌های قفل‌شده باز می‌شوند. بخش بدن من در دسترس است.</p>
      )}
      <p className="muted mt-2">برای پرداخت یا تمدید عضویت، به پذیرش باشگاه مراجعه کنید.</p>
      <MembershipStatusActions />
    </section>
  );
}

function formatApiError(data) {
  if (typeof data === "string") return data;
  const first = Object.values(data)[0];
  return Array.isArray(first) ? first[0] : String(first);
}

export default function SettingsPage() {
  const { user, role, updateProfile } = useAuth();

  const [firstName, setFirstName] = useState(user?.first_name ?? "");
  const [lastName, setLastName] = useState(user?.last_name ?? "");
  const [email, setEmail] = useState(user?.email ?? "");
  const [phoneNumber, setPhoneNumber] = useState(user?.phone_number ?? "");
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState(null);
  const [savedMessage, setSavedMessage] = useState(null);

  async function handleSubmit(e) {
    e.preventDefault();
    setError(null);
    setSavedMessage(null);
    setIsSaving(true);
    try {
      await updateProfile({
        first_name: firstName,
        last_name: lastName,
        email,
        phone_number: phoneNumber,
      });
      setSavedMessage("تغییرات ذخیره شد.");
    } catch (err) {
      setError(err?.response?.data ? formatApiError(err.response.data) : "ذخیره تغییرات با مشکل مواجه شد.");
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <div className="form-page">
      <h1 className="page-title">تنظیمات حساب</h1>
      <p className="page-subtitle">اطلاعات شخصی خود را مشاهده و ویرایش کنید.</p>

      {role === "member" && <MembershipStatus user={user} />}

      <form className="card form-card" onSubmit={handleSubmit} noValidate>
        <div className="field-row">
          <label className="field">
            <span className="label">نام کاربری</span>
            <input className="input" dir="ltr" value={user?.username ?? ""} disabled />
          </label>
          <label className="field">
            <span className="label">نقش</span>
            <input className="input" value={ROLE_LABELS[role] ?? role ?? ""} disabled />
          </label>
        </div>

        {/* Shown, not editable — correcting an identity document is an
            admin job, not something you change about yourself. */}
        <label className="field">
          <span className="label">کد ملی</span>
          <input className="input" dir="ltr" value={user?.national_id ?? "—"} disabled />
        </label>

        <div className="field-row">
          <label className="field">
            <span className="label">نام</span>
            <input className="input" dir="auto" value={firstName} onChange={(e) => setFirstName(e.target.value)} />
          </label>
          <label className="field">
            <span className="label">نام خانوادگی</span>
            <input className="input" dir="auto" value={lastName} onChange={(e) => setLastName(e.target.value)} />
          </label>
        </div>

        <label className="field">
          <span className="label">ایمیل</span>
          <input className="input" dir="ltr" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>

        <label className="field">
          <span className="label">شماره تماس</span>
          <input className="input" dir="ltr" value={phoneNumber} onChange={(e) => setPhoneNumber(e.target.value)} />
        </label>

        {error && (
          <p className="error-text" role="alert">
            {error}
          </p>
        )}
        {savedMessage && <p className="success-text">{savedMessage}</p>}

        <div className="form-actions">
          <button className="btn btn-primary" type="submit" disabled={isSaving}>
            {isSaving ? "در حال ذخیره…" : "ذخیره تغییرات"}
          </button>
        </div>
      </form>

      <ChangePasswordForm />

      {/* Gym-wide, not part of this account — hence the separate card and
          its own heading. Trainers and admins set these; everyone else
          never sees that they exist. */}
      {(role === "trainer" || role === "admin") && <BodyPhotoExampleManager />}
    </div>
  );
}
