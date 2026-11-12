export type SalesPeriod =
  | "today"
  | "week"
  | "month"
  | "year"
  | "custom";

export function saudiToday(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Riyadh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const value = (type: string) =>
    parts.find((part) => part.type === type)?.value ?? "";
  return `${value("year")}-${value("month")}-${value("day")}`;
}

export function getSalesPeriodRange(
  period: SalesPeriod,
  start?: string,
  end?: string,
  now = new Date(),
) {
  const today = saudiToday(now);
  if (period === "custom") {
    const from = isDate(start) ? start : today.slice(0, 7) + "-01";
    const to = isDate(end) && end >= from ? end : today;
    return { start: from, end: to };
  }
  if (period === "today") return { start: today, end: today };
  if (period === "year") return { start: `${today.slice(0, 4)}-01-01`, end: today };
  if (period === "month") {
    return { start: `${today.slice(0, 7)}-01`, end: today };
  }
  const date = new Date(`${today}T00:00:00.000Z`);
  const weekday = date.getUTCDay();
  const daysSinceMonday = (weekday + 6) % 7;
  date.setUTCDate(date.getUTCDate() - daysSinceMonday);
  return { start: date.toISOString().slice(0, 10), end: today };
}

export function isDate(value?: string): value is string {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}
