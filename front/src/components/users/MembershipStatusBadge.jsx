const MEMBERSHIP_STATUSES = {
  active: { label: "فعال", appearance: "badge-success badge-live" },
  scheduled: { label: "در انتظار شروع", appearance: "badge-accent" },
  expired: { label: "منقضی شده", appearance: "badge-danger" },
  inactive: { label: "غیرفعال", appearance: "badge-neutral" },
};

export default function MembershipStatusBadge({ member }) {
  const { label, appearance } = MEMBERSHIP_STATUSES[member.membership_status]
    ?? MEMBERSHIP_STATUSES[member.is_membership_active ? "active" : "inactive"];
  return <span className={`badge ${appearance}`}>{label}</span>;
}
