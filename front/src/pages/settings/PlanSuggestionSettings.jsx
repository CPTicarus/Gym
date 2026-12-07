import { useEffect, useState } from "react";

import {
  getPlanSuggestionSettings,
  removePlanSuggestionKey,
  savePlanSuggestionKey,
} from "../../api/planSuggestions.js";
import {
  DEFAULT_PLAN_SUGGESTION_PROVIDER,
  PLAN_SUGGESTION_PROVIDER_LABELS,
} from "../../constants/planSuggestionProviders.js";

export default function PlanSuggestionSettings() {
  const [settings, setSettings] = useState(null);
  const [selectedProvider, setSelectedProvider] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const [key, setKey] = useState("");
  const [operation, setOperation] = useState(null);
  const [feedback, setFeedback] = useState(null);
  const savedProvider = settings?.provider ?? DEFAULT_PLAN_SUGGESTION_PROVIDER;
  const provider = selectedProvider ?? savedProvider;

  useEffect(() => {
    const controller = new AbortController();
    getPlanSuggestionSettings(controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) setSettings(result);
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setFeedback({ error: true, message: "دریافت وضعیت پیشنهاد برنامه انجام نشد." });
        }
      });
    return () => controller.abort();
  }, [attempt]);

  async function save(event) {
    event.preventDefault();
    if (operation) return;
    const value = key.trim();
    if (!/^[\x21-\x7e]{1,512}$/.test(value)) {
      setFeedback({ error: true, message: "کلید API را با نویسه‌های انگلیسی و بدون فاصله وارد کنید." });
      return;
    }
    setOperation("save");
    setFeedback(null);
    try {
      const result = await savePlanSuggestionKey(provider, value);
      setSettings(result);
      setSelectedProvider(null);
      setKey("");
      setFeedback({ message: "کلید API ذخیره شد." });
    } catch {
      setFeedback({ error: true, message: "ذخیره کلید API انجام نشد. دوباره تلاش کنید." });
    } finally {
      setOperation(null);
    }
  }

  async function remove() {
    if (operation) return;
    setOperation("remove");
    setFeedback(null);
    try {
      const result = await removePlanSuggestionKey();
      setSettings(result);
      setSelectedProvider(null);
      setKey("");
      setFeedback({ message: "کلید API حذف شد." });
    } catch {
      setFeedback({ error: true, message: "حذف کلید API انجام نشد. دوباره تلاش کنید." });
    } finally {
      setOperation(null);
    }
  }

  return (
    <section className="card" aria-labelledby="plan-suggestion-heading">
      <h2 id="plan-suggestion-heading" className="mb-2 text-lg">پیشنهاد برنامه با هوش مصنوعی</h2>
      <p className="mb-4 text-sm text-muted">
        سرویس هوش مصنوعی را انتخاب کنید و کلید API همان سرویس را وارد کنید تا مربیان بتوانند برای اعضای خود پیشنهاد برنامه بگیرند.
        با هر درخواست، آخرین اندازه‌های بدن، موارد پزشکی از پیش تعریف‌شده و ساختار حداکثر سه برنامهٔ اخیرِ هم‌نوع عضو به سرویس تنظیم‌شده فرستاده می‌شود.
        نام و شناسهٔ حرکات یا اطلاعات خوراکی‌های مرتبط از کتابخانهٔ باشگاه نیز ارسال می‌شود.
      </p>
      {settings === null ? (
        feedback ? (
          <>
            <p className="error-text" role="alert">{feedback.message}</p>
            <button type="button" className="btn btn-ghost" onClick={() => {
              setFeedback(null);
              setAttempt((current) => current + 1);
            }}>
              تلاش دوباره
            </button>
          </>
        ) : <p className="muted" role="status">در حال دریافت وضعیت…</p>
      ) : (
        <form onSubmit={save}>
          <p className="mb-3 text-sm">
            {settings.configured
              ? <>پیشنهاد برنامه با <bdi>{PLAN_SUGGESTION_PROVIDER_LABELS[savedProvider]}</bdi> فعال است.</>
              : "پیشنهاد برنامه غیرفعال است."}
          </p>
          <fieldset disabled={Boolean(operation)} className="min-w-0">
            <label className="field">
              <span className="label">سرویس هوش مصنوعی</span>
              <select
                className="select"
                dir="ltr"
                value={provider}
                onChange={(event) => {
                  setSelectedProvider(event.target.value);
                  setKey("");
                  setFeedback(null);
                }}
              >
                {Object.entries(PLAN_SUGGESTION_PROVIDER_LABELS).map(([value, label]) => (
                  <option key={value} value={value}>{label}</option>
                ))}
              </select>
            </label>
            {provider === "gemini" && (
              <p className="mb-3 text-sm text-muted">
                برای پیشنهادهای مبتنی بر داده‌های اعضا، از کلید API پروژهٔ Gemini با صورت‌حساب فعال استفاده کنید.
              </p>
            )}
            <label className="field">
              <span className="label">{settings.configured && provider === savedProvider ? "کلید API جدید" : "کلید API"}</span>
              <input
                className="input"
                type="password"
                dir="ltr"
                autoComplete="off"
                spellCheck={false}
                maxLength={512}
                value={key}
                onChange={(event) => {
                  setKey(event.target.value);
                  setFeedback(null);
                }}
              />
            </label>
            {feedback && (
              <p role={feedback.error ? "alert" : "status"} className={feedback.error ? "error-text" : "success-text"}>
                {feedback.message}
              </p>
            )}
            <div className="form-actions">
              {settings.configured && (
                <button type="button" className="btn btn-danger" onClick={remove}>
                  {operation === "remove" ? "در حال حذف…" : "حذف کلید و غیرفعال‌کردن"}
                </button>
              )}
              <button type="submit" className="btn btn-primary" disabled={!key.trim()}>
                {operation === "save" ? "در حال ذخیره…" : "ذخیره کلید API"}
              </button>
            </div>
          </fieldset>
        </form>
      )}
    </section>
  );
}
