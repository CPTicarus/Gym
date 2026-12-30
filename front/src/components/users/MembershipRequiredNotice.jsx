import { useLocation } from "react-router-dom";

import { NAV_ITEMS } from "../../constants/navigation.js";
import { LockIcon } from "../common/icons.jsx";
import MembershipStatusActions from "./MembershipStatusActions.jsx";

export default function MembershipRequiredNotice() {
  const { pathname } = useLocation();
  const path = pathname.toLowerCase();
  const section = NAV_ITEMS.find(({ to }) => path === to || path.startsWith(to + "/"));

  return (
    <div className="form-page">
      <h1 className="page-title">{section?.label ?? "عضویت باشگاه"}</h1>
      <section className="card plan-lock mt-4" aria-labelledby="membership-required-title">
        <div className="plan-lock-icon"><LockIcon size={28} /></div>
        <h2 id="membership-required-title" className="plan-section-title">
          این بخش پس از فعال شدن عضویت در دسترس است.
        </h2>
        <p className="plan-lock-text muted">برای فعال کردن یا تمدید عضویت، با پذیرش باشگاه هماهنگ کنید.</p>
        <MembershipStatusActions showSettingsLink />
      </section>
    </div>
  );
}
