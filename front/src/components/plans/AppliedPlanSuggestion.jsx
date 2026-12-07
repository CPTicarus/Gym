import PlanSuggestionContent from "./PlanSuggestionContent.jsx";

export default function AppliedPlanSuggestion({ draft, planType, onDiscard, disabled }) {
  return (
    <div className="mb-4 rounded-lg border border-line p-3">
      <details>
        <summary className="cursor-pointer text-sm font-semibold">محتوای برنامهٔ پیشنهادی</summary>
        <div className="mt-3">
          <PlanSuggestionContent draft={draft} planType={planType} />
        </div>
      </details>
      <p className="muted mt-2 text-sm">پس از ساخت برنامه می‌توانید این موارد را در سازندهٔ برنامه ویرایش کنید.</p>
      <button type="button" className="btn btn-ghost btn-sm mt-2" onClick={onDiscard} disabled={disabled}>
        حذف محتوای پیشنهادی
      </button>
    </div>
  );
}
