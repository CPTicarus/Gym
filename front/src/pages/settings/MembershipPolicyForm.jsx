import { useEffect, useRef, useState } from "react";

import { fetchMembershipPolicy } from "../../api/config.js";
import Modal from "../../components/common/Modal.jsx";
import { useAppConfig } from "../../hooks/useAppConfig.js";

const CONFIRMATION_DELAY_MS = 1000;

const POLICY_FIELDS = [
  {
    key: "self_signup_enabled",
    label: "ثبت‌نام توسط اعضا",
    description: "با فعال بودن این گزینه، افراد می‌توانند خودشان حساب عضویت بسازند. مدیر و مربی در هر دو حالت می‌توانند عضو جدید ثبت کنند.",
  },
  {
    key: "allow_unpaid_feature_access",
    label: "دسترسی به امکانات قبل از پرداخت عضویت",
    description: "با فعال بودن این گزینه، اعضا می‌توانند پیش از پرداخت از حرکات، مقالات و گفتگو استفاده کنند. با غیرفعال بودن آن، این بخش‌ها برای اعضای بدون عضویت فعال پیام فعال‌سازی نشان می‌دهند. بخش بدن من و تنظیمات حساب در هر دو حالت در دسترس هستند.",
  },
  {
    key: "plans_included_in_membership",
    label: "برنامه‌های اختصاص‌یافته در هزینهٔ عضویت",
    description: "عضویت فعال برای دیدن برنامه‌های تمرین، تغذیه و مکمل لازم است. با غیرفعال کردن این گزینه، هر برنامه علاوه بر عضویت فعال به قیمت و پرداخت جداگانه نیاز دارد. برنامه‌های موجودِ بدون قیمت در انتظار تعیین قیمت قرار می‌گیرند و پرداخت‌های ثبت‌شده معتبر می‌مانند.",
  },
  {
    key: "member_chooses_trainer",
    label: "انتخاب مربی هنگام ثبت‌نام",
    description: "در ثبت‌نام عمومی، عضو می‌تواند یک مربی فعال انتخاب کند یا انتخاب را به باشگاه بسپارد. با غیرفعال کردن این گزینه، افراد تازه‌ثبت‌نام‌شده در فهرست اعضای بدون مربی قرار می‌گیرند.",
  },
];

function PolicyChangeConfirmation({ change, onConfirm, onCancel }) {
  const [canConfirm, setCanConfirm] = useState(false);

  useEffect(() => {
    const timeout = window.setTimeout(() => setCanConfirm(true), CONFIRMATION_DELAY_MS);
    return () => window.clearTimeout(timeout);
  }, []);

  return (
    <Modal title="تأیید تغییر تنظیمات عضویت" onClose={onCancel}>
      <div className="notice">
        <p className="notice-title">
          {change.checked ? "فعال کردن" : "غیرفعال کردن"} «{change.label}»
        </p>
        <p>{change.description}</p>
      </div>
      <p className="text-sm text-muted">این تغییر پس از ذخیرهٔ تنظیمات اعمال می‌شود.</p>
      <div className="form-actions">
        <button type="button" className="btn btn-ghost" onClick={onCancel} autoFocus>لغو</button>
        <button type="button" className="btn btn-primary" disabled={!canConfirm} onClick={() => {
          if (canConfirm) onConfirm();
        }}>
          {canConfirm ? "تأیید تغییر" : "۱ ثانیه صبر کنید…"}
        </button>
      </div>
    </Modal>
  );
}

export default function MembershipPolicyForm() {
  const { saveMembershipPolicy } = useAppConfig();
  const [policy, setPolicy] = useState(null);
  const [changes, setChanges] = useState({});
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const [pendingChange, setPendingChange] = useState(null);
  const lastSwitch = useRef(null);
  const hasChanges = Object.keys(changes).length > 0;

  useEffect(() => {
    const controller = new AbortController();
    fetchMembershipPolicy(controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) setPolicy(result);
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setFeedback({ error: true, message: "دریافت تنظیمات عضویت انجام نشد." });
        }
      });
    return () => controller.abort();
  }, [loadAttempt]);

  useEffect(() => {
    if (pendingChange === null && lastSwitch.current) {
      lastSwitch.current.focus();
      lastSwitch.current = null;
    }
  }, [pendingChange]);

  function confirmChange() {
    const { key, checked } = pendingChange;
    setPendingChange(null);
    setFeedback(null);
    setChanges((current) => {
      const updated = { ...current, [key]: checked };
      if (checked === policy[key]) delete updated[key];
      return updated;
    });
  }

  async function submit(event) {
    event.preventDefault();
    if (!hasChanges || saving || pendingChange) return;
    setSaving(true);
    setFeedback(null);
    try {
      setPolicy(await saveMembershipPolicy(changes));
      setChanges({});
      setFeedback({ message: "تنظیمات عضویت ذخیره شد." });
    } catch {
      setFeedback({ error: true, message: "ذخیره تنظیمات عضویت انجام نشد. دوباره تلاش کنید." });
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="card" aria-labelledby="membership-policy-heading">
      <h2 id="membership-policy-heading" className="mb-4 text-lg">ثبت‌نام و دسترسی اعضا</h2>
      {policy === null ? (
        feedback ? (
          <>
            <p className="error-text" role="alert">{feedback.message}</p>
            <button type="button" className="btn btn-ghost" onClick={() => {
              setFeedback(null);
              setLoadAttempt((attempt) => attempt + 1);
            }}>
              تلاش دوباره
            </button>
          </>
        ) : <p className="muted" role="status">در حال دریافت تنظیمات عضویت…</p>
      ) : (
        <form onSubmit={submit}>
          <fieldset disabled={saving || pendingChange !== null} className="min-w-0">
            <div className="space-y-4">
              {POLICY_FIELDS.map(({ key, label, description }) => {
                const descriptionId = "membership-policy-" + key;
                return (
                  <div key={key}>
                    <label className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        role="switch"
                        name={key}
                        checked={changes[key] ?? policy[key]}
                        onChange={(event) => {
                          lastSwitch.current = event.currentTarget;
                          setPendingChange({ key, label, description, checked: event.currentTarget.checked });
                        }}
                        aria-haspopup="dialog"
                        aria-describedby={descriptionId}
                      />
                      <span>{label}</span>
                    </label>
                    <p id={descriptionId} className="mt-1 text-sm text-muted">{description}</p>
                  </div>
                );
              })}
            </div>
            {feedback && (
              <p role={feedback.error ? "alert" : "status"} className={feedback.error ? "error-text" : "success-text"}>
                {feedback.message}
              </p>
            )}
            <div className="form-actions">
              <button type="button" className="btn btn-ghost" disabled={!hasChanges} onClick={() => {
                setChanges({});
                setFeedback(null);
              }}>
                لغو تغییرات
              </button>
              <button type="submit" className="btn btn-primary" disabled={!hasChanges}>
                {saving ? "در حال ذخیره…" : "ذخیره تنظیمات عضویت"}
              </button>
            </div>
          </fieldset>
        </form>
      )}
      {pendingChange && (
        <PolicyChangeConfirmation
          change={pendingChange}
          onConfirm={confirmChange}
          onCancel={() => setPendingChange(null)}
        />
      )}
    </section>
  );
}
