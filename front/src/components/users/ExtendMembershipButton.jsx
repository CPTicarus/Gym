import { useState } from "react";

import { extendMembership } from "../../api/users.js";
import { formatDate, fullName } from "../../utils/format.js";
import { toPersianDigits } from "../../utils/jalali.js";

export const EXTEND_DAYS = 30;

/**
 * "+۳۰ روز": a month more on a member's membership, for when they've paid.
 *
 * Confirm the extension and show the dates returned by the server.
 * Disable the button during the request to prevent a duplicate submission.
 *
 * `onExtended(updatedUser)` on success; `onError(message)` on failure.
 */
export default function ExtendMembershipButton({ member, onExtended, onError }) {
  const [isBusy, setIsBusy] = useState(false);
  const days = toPersianDigits(EXTEND_DAYS);

  async function handleClick() {
    const name = fullName(member);
    const question = `${days} روز به عضویت «${name}» اضافه شود؟`;
    if (!window.confirm(question)) return;

    setIsBusy(true);
    try {
      onExtended(await extendMembership(member.id, EXTEND_DAYS));
    } catch {
      onError("تمدید عضویت با مشکل مواجه شد.");
    } finally {
      setIsBusy(false);
    }
  }

  return (
    <button
      type="button"
      className="btn btn-ghost btn-sm"
      onClick={handleClick}
      disabled={isBusy}
      aria-label={`افزودن ${days} روز به عضویت ${fullName(member)}`}
    >
      {isBusy ? "در حال تمدید…" : `+ ${days} روز`}
    </button>
  );
}

/** The line to show once it's done: how long, and until when. */
export function extendedMessage(updated) {
  return `${toPersianDigits(EXTEND_DAYS)} روز به عضویت «${fullName(updated)}» اضافه شد. تاریخ پایان عضویت ${formatDate(
    updated.membership_end_date
  )} است.`;
}
