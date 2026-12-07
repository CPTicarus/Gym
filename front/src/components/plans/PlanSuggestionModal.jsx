import { useEffect, useRef, useState } from "react";

import { suggestPlan } from "../../api/planSuggestions.js";
import { DIET_PLAN_KINDS } from "../../constants/planOptions.js";
import { PLAN_SUGGESTION_PROVIDER_LABELS } from "../../constants/planSuggestionProviders.js";
import { fullName } from "../../utils/format.js";
import Modal from "../common/Modal.jsx";
import PlanSuggestionContent from "./PlanSuggestionContent.jsx";

const SUGGESTION_ERRORS = {
  catalog_empty: "برای دریافت پیشنهاد، ابتدا حرکت یا خوراکی متناسب با نوع برنامه را به کتابخانه اضافه کنید.",
  configuration_invalid: "کلید سرویس قابل استفاده نیست. از مدیر باشگاه بخواهید کلید را دوباره ذخیره کند.",
  suggestions_disabled: "پیشنهاد برنامه در تنظیمات باشگاه غیرفعال است.",
  provider_auth: "سرویس هوش مصنوعی کلید را نپذیرفت. از مدیر باشگاه بخواهید کلید را بررسی کند.",
  provider_changed: "سرویس هوش مصنوعی باشگاه تغییر کرده است. صفحه را دوباره بارگذاری کنید و درخواست تازه‌ای بدهید.",
  provider_rate_limited: "سرویس هوش مصنوعی فعلاً درخواست بیشتری نمی‌پذیرد. کمی بعد دوباره تلاش کنید.",
  provider_unavailable: "سرویس هوش مصنوعی فعلاً در دسترس نیست. کمی بعد دوباره تلاش کنید.",
  provider_timeout: "سرویس هوش مصنوعی به‌موقع پاسخ نداد. دوباره تلاش کنید.",
  provider_refused: "سرویس هوش مصنوعی برای این عضو برنامه‌ای پیشنهاد نکرد.",
  incomplete_suggestion: "پیشنهاد برنامه ناقص بود. دوباره تلاش کنید.",
  invalid_suggestion: "ساختار پیشنهاد دریافتی قابل استفاده نبود. دوباره تلاش کنید.",
  400: "اطلاعات ثبت‌شدهٔ عضو برای دریافت پیشنهاد کافی یا معتبر نیست.",
  403: "دسترسی به پیشنهاد برنامه برای این عضو وجود ندارد.",
  404: "عضو انتخاب‌شده دیگر در دسترس نیست.",
  429: "تعداد درخواست‌ها بیش از حد مجاز است. کمی بعد دوباره تلاش کنید.",
};

export default function PlanSuggestionModal({ member, planType, provider, onClose, onUseSuggestion }) {
  const isDiet = planType === "diet";
  const [dietKind, setDietKind] = useState("weekly");
  const [isGenerating, setIsGenerating] = useState(false);
  const [suggestionError, setSuggestionError] = useState("");
  const [suggestion, setSuggestion] = useState(null);
  const request = useRef(null);

  useEffect(() => () => request.current?.abort(), []);

  async function generate() {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setIsGenerating(true);
    setSuggestionError("");
    try {
      const result = await suggestPlan(member.id, planType, isDiet ? dietKind : undefined, provider, controller.signal);
      if (!controller.signal.aborted) setSuggestion(result);
    } catch (error) {
      if (controller.signal.aborted) return;
      const { data, status } = error.response ?? {};
      setSuggestionError(
        SUGGESTION_ERRORS[data?.code] ?? SUGGESTION_ERRORS[status] ?? "دریافت پیشنهاد انجام نشد. دوباره تلاش کنید."
      );
    } finally {
      request.current = null;
      if (!controller.signal.aborted) setIsGenerating(false);
    }
  }

  return (
    <Modal title={isDiet ? "پیشنهاد برنامه غذایی" : "پیشنهاد برنامه تمرینی"} onClose={onClose}>
      <p className="mb-3 text-sm">عضو <strong><bdi>{fullName(member)}</bdi></strong></p>
      {!suggestion && (
        <>
          {isDiet && (
            <label className="field">
              <span className="label">نوع برنامه</span>
              <select
                className="select"
                value={dietKind}
                disabled={isGenerating}
                onChange={(event) => {
                  setDietKind(event.target.value);
                  setSuggestionError("");
                }}
              >
                {DIET_PLAN_KINDS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </label>
          )}
          <p className="muted text-sm">
            برای ساخت پیشنهاد، آخرین اندازه‌های بدن، موارد پزشکی از پیش تعریف‌شده و ساختار حداکثر سه برنامهٔ اخیرِ هم‌نوع عضو
            به <bdi>{PLAN_SUGGESTION_PROVIDER_LABELS[provider]}</bdi> فرستاده می‌شود.
            نام و شناسهٔ حرکات یا اطلاعات خوراکی‌های مرتبط از کتابخانهٔ باشگاه نیز ارسال می‌شود.
            فقط با اجازهٔ عضو درخواست پیشنهاد بدهید.
          </p>
          {suggestionError && <p className="error-text" role="alert">{suggestionError}</p>}
          <div className="form-actions">
            <button type="button" className="btn btn-primary" onClick={generate} disabled={isGenerating}>
              {isGenerating ? "در حال دریافت پیشنهاد…" : "دریافت پیشنهاد"}
            </button>
          </div>
        </>
      )}

      {suggestion && (
        <>
          <p className="muted mb-3 text-sm">پیشنهاد را پیش از ذخیره و اختصاص برنامه بررسی کنید.</p>
          <h3 className="mb-2" dir="auto">{suggestion.name}</h3>
          <p className="mb-3 whitespace-pre-wrap break-words text-sm" dir="auto">{suggestion.description}</p>
          <PlanSuggestionContent draft={suggestion} planType={planType} />
          <div className="form-actions">
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => onUseSuggestion(suggestion, isDiet ? dietKind : undefined)}
            >
              انتقال به فرم برنامه
            </button>
          </div>
        </>
      )}
    </Modal>
  );
}
