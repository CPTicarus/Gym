import { useState } from "react";
import { Link } from "react-router-dom";

import { useAuth } from "../../hooks/useAuth.js";

export default function MembershipStatusActions({ showSettingsLink = false }) {
  const { refreshProfile } = useAuth();
  const [status, setStatus] = useState("idle");

  async function handleRefresh() {
    setStatus("loading");
    try {
      await refreshProfile();
      setStatus("done");
    } catch {
      setStatus("error");
    }
  }

  return (
    <>
      <div className="form-actions">
        {showSettingsLink && <Link to="/settings" className="btn btn-primary">وضعیت عضویت</Link>}
        <button type="button" className="btn btn-ghost" onClick={handleRefresh} disabled={status === "loading"}>
          {status === "loading" ? "در حال بررسی…" : "بررسی دوباره وضعیت عضویت"}
        </button>
      </div>
      {status === "done" && <p className="success-text" role="status">وضعیت عضویت به‌روز شد.</p>}
      {status === "error" && <p className="error-text" role="alert">بررسی وضعیت عضویت انجام نشد. دوباره تلاش کنید.</p>}
    </>
  );
}
