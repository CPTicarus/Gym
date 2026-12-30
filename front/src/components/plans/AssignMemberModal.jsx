import { useCallback, useEffect, useState } from "react";

import { listUsers } from "../../api/users.js";
import { useAppConfig } from "../../hooks/useAppConfig.js";
import { fullName } from "../../utils/format.js";
import { getBmiCategory } from "../../utils/bmi.js";
import Modal from "../common/Modal.jsx";
import AssignmentQuoteForm from "./AssignmentQuoteForm.jsx";

function isOutOfBmiRange(bmi, minBmi, maxBmi) {
  if (bmi == null) return false;
  if (minBmi != null && bmi < minBmi) return true;
  if (maxBmi != null && bmi > maxBmi) return true;
  return false;
}

export default function AssignMemberModal({ onClose, onAssign, planName, minBmi, maxBmi }) {
  const { plansIncludedInMembership, refreshConfig } = useAppConfig();
  const [search, setSearch] = useState("");
  const [members, setMembers] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isCheckingPolicy, setIsCheckingPolicy] = useState(true);
  const [error, setError] = useState(null);
  const [assigningId, setAssigningId] = useState(null);
  const [assignedIds, setAssignedIds] = useState([]);
  const [quoteRequested, setQuoteRequested] = useState(false);
  const [quoteMember, setQuoteMember] = useState(null);

  const load = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const params = { role: "member" };
      if (search) params.search = search;
      const data = await listUsers(params);
      setMembers(data.results ?? data);
    } catch {
      setError("بارگذاری فهرست اعضا با مشکل مواجه شد.");
    } finally {
      setIsLoading(false);
    }
  }, [search]);

  useEffect(() => {
    const timeout = setTimeout(load, 250);
    return () => clearTimeout(timeout);
  }, [load]);

  useEffect(() => {
    refreshConfig().catch(() => {}).finally(() => setIsCheckingPolicy(false));
  }, [refreshConfig]);

  async function assign(member, quote) {
    await onAssign(member.id, quote);
    setAssignedIds((prev) => [...prev, member.id]);
    setQuoteMember(null);
  }

  async function handleSelect(member) {
    setError(null);
    if (quoteRequested) {
      setQuoteMember(member);
      return;
    }

    setAssigningId(member.id);
    try {
      const policy = await refreshConfig().catch(() => null);
      const plansIncluded = policy?.plans_included_in_membership ?? plansIncludedInMembership;
      if (!plansIncluded) {
        setQuoteMember(member);
        return;
      }

      await assign(member);
    } catch (err) {
      const data = err?.response?.data;
      refreshConfig().catch(() => {});
      if (data?.price_amount || data?.price_currency) {
        setQuoteMember(member);
      } else {
        setError("اختصاص برنامه با مشکل مواجه شد.");
      }
    } finally {
      setAssigningId(null);
    }
  }

  return (
    <Modal title={`اختصاص «${planName}»`} onClose={onClose}>
      {quoteMember ? (
        <AssignmentQuoteForm
          key={quoteMember.id}
          onCancel={() => setQuoteMember(null)}
          onSave={(quote) => assign(quoteMember, quote)}
          submitLabel="اختصاص با این قیمت"
        >
          <p className="muted plan-section-hint">
            مبلغ اختصاص برنامه به {fullName(quoteMember)} را وارد کنید.
          </p>
        </AssignmentQuoteForm>
      ) : (
        <>
          <input
            className="input assign-search"
            type="search"
            dir="auto"
            placeholder="جستجوی عضو…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          {!isCheckingPolicy && (plansIncludedInMembership ? (
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={quoteRequested}
                onChange={(e) => setQuoteRequested(e.target.checked)}
              />
              ثبت قیمت هنگام اختصاص
            </label>
          ) : (
            <p className="muted plan-section-hint">برای هر عضو مبلغ برنامه را جداگانه وارد کنید.</p>
          ))}

          {error && <p className="error-text" role="alert">{error}</p>}

          {isLoading ? (
            <p className="muted">در حال بارگذاری…</p>
          ) : members.length === 0 ? (
            <p className="muted">عضوی پیدا نشد.</p>
          ) : (
            <ul className="assign-list">
              {members.map((m) => {
                const name = fullName(m);
                const isAssigned = assignedIds.includes(m.id);
                const outOfRange = isOutOfBmiRange(m.bmi, minBmi, maxBmi);
                const category = getBmiCategory(m.bmi);
                return (
                  <li key={m.id} className="assign-row">
                    <div className="assign-row-main">
                      <span className="assign-name">{name}</span>
                      <span className="flex items-center gap-2">
                        <span className="muted assign-username ltr">{m.username}</span>
                        {m.bmi != null && (
                          <span className={`badge badge-${outOfRange ? "danger" : category?.variant ?? "neutral"}`}>
                            BMI: {m.bmi}
                          </span>
                        )}
                      </span>
                    </div>
                    <button
                      type="button"
                      className={`btn btn-sm ${isAssigned ? "btn-ghost" : "btn-primary"}`}
                      onClick={() => handleSelect(m)}
                      disabled={isCheckingPolicy || isAssigned || assigningId !== null}
                    >
                      {isAssigned ? "اختصاص داده شد" : assigningId === m.id ? "…" : "اختصاص"}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}
    </Modal>
  );
}
