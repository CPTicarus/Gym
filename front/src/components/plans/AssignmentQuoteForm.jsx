import { useState } from "react";

import { toEnglishDigits } from "../../utils/jalali.js";

export default function AssignmentQuoteForm({
  assignment,
  onSave,
  onCancel,
  submitLabel = "ذخیره قیمت",
  children,
}) {
  const [amount, setAmount] = useState(assignment?.price_amount ?? "");
  const [currency, setCurrency] = useState(assignment?.price_currency ?? "");
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState(null);

  async function handleSubmit(event) {
    event.preventDefault();
    const priceAmount = toEnglishDigits(amount).trim().replace("٫", ".");
    const priceCurrency = currency.trim().toUpperCase();
    if (!/^\d{1,12}(?:\.\d{1,2})?$/.test(priceAmount) || Number(priceAmount) <= 0) {
      setError("مبلغ مثبت با حداکثر دو رقم اعشار وارد کنید.");
      return;
    }
    if (!/^[A-Z]{3}$/.test(priceCurrency)) {
      setError("کد سه‌حرفی ارز را وارد کنید.");
      return;
    }
    setError(null);
    setIsSaving(true);
    try {
      await onSave({ price_amount: priceAmount, price_currency: priceCurrency });
    } catch (err) {
      if (err?.response?.data?.price_currency) {
        setError("کد ارز واردشده معتبر نیست.");
      } else if (err?.response?.data?.price_amount) {
        setError("ثبت این مبلغ ممکن نیست. قیمت و وضعیت پرداخت را بررسی کنید.");
      } else {
        setError("ذخیره قیمت با مشکل مواجه شد.");
      }
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <form onSubmit={handleSubmit}>
      {children}
      <div className="field-row">
        <label className="field">
          <span className="label">مبلغ برنامه</span>
          <input
            className="input"
            dir="ltr"
            inputMode="decimal"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            required
            disabled={isSaving}
          />
        </label>
        <label className="field">
          <span className="label">کد ارز</span>
          <input
            className="input"
            dir="ltr"
            placeholder="IRR"
            value={currency}
            onChange={(e) => setCurrency(e.target.value.toUpperCase())}
            maxLength={3}
            required
            disabled={isSaving}
          />
        </label>
      </div>
      {error && <p className="error-text" role="alert">{error}</p>}
      <div className="form-actions">
        <button type="button" className="btn btn-ghost" onClick={onCancel} disabled={isSaving}>
          انصراف
        </button>
        <button type="submit" className="btn btn-primary" disabled={isSaving}>
          {isSaving ? "در حال ذخیره…" : submitLabel}
        </button>
      </div>
    </form>
  );
}
