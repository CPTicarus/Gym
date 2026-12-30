import { useState } from "react";

import { recordAssignmentPayment, saveAssignmentQuote } from "../../api/planAssignments.js";
import { useAppConfig } from "../../hooks/useAppConfig.js";
import { formatDate } from "../../utils/format.js";
import { formatPlanPrice } from "../../utils/planPrice.js";
import Modal from "../common/Modal.jsx";
import AssignmentQuoteForm from "./AssignmentQuoteForm.jsx";

export default function AssignmentPayment({
  assignment,
  kind,
  canPrice,
  canRecordPayment,
  onChanged,
}) {
  const { plansIncludedInMembership } = useAppConfig();
  const [isQuoteOpen, setIsQuoteOpen] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [error, setError] = useState(null);

  const price = formatPlanPrice(assignment.price_amount, assignment.price_currency);
  const isPaid = Boolean(assignment.paid_at);
  const status = plansIncludedInMembership
    ? "مشمول حق عضویت"
    : price ? "پرداخت ثبت نشده" : "در انتظار قیمت";

  async function handleRecordPayment() {
    if (!window.confirm(`دریافت ${price} بابت «${assignment.plan_name}» ثبت شود؟`)) return;
    setError(null);
    setIsRecording(true);
    try {
      const updated = await recordAssignmentPayment(kind, assignment.id);
      onChanged(updated);
    } catch {
      setError("ثبت یا بارگذاری پرداخت با مشکل مواجه شد.");
    } finally {
      setIsRecording(false);
    }
  }

  return (
    <div className="flex flex-col gap-1">
      <div className="flex flex-wrap items-center gap-2">
        {price && <bdi dir="ltr" className="assignment-meta">{price}</bdi>}
        {isPaid ? (
          <span className="badge badge-success" title={assignment.paid_at}>
            پرداخت ثبت شد · {formatDate(assignment.paid_at)}
          </span>
        ) : (
          <span className="badge badge-neutral">{status}</span>
        )}
      </div>
      {!isPaid && (
        <div className="flex flex-wrap gap-2">
          {canPrice && (
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setIsQuoteOpen(true)}>
              {price ? "ویرایش قیمت" : "ثبت قیمت"}
            </button>
          )}
          {canRecordPayment && price && (
            <button type="button" className="btn btn-secondary btn-sm" onClick={handleRecordPayment}
              disabled={isRecording}>
              {isRecording ? "در حال ثبت…" : "ثبت پرداخت"}
            </button>
          )}
        </div>
      )}
      {error && <p className="error-text" role="alert">{error}</p>}
      {isQuoteOpen && !isPaid && (
        <Modal title={`قیمت «${assignment.plan_name}»`} onClose={() => setIsQuoteOpen(false)}>
          <AssignmentQuoteForm
            assignment={assignment}
            onCancel={() => setIsQuoteOpen(false)}
            onSave={async (quote) => {
              const updated = await saveAssignmentQuote(kind, assignment.id, quote);
              onChanged(updated);
              setIsQuoteOpen(false);
            }}
          />
        </Modal>
      )}
    </div>
  );
}
