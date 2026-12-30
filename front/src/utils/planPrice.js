const priceFormatter = new Intl.NumberFormat("fa-IR", { maximumFractionDigits: 2 });

export function formatPlanPrice(amount, currency) {
  if (amount == null || !currency) return null;
  return `${priceFormatter.format(amount)} ${currency}`;
}
