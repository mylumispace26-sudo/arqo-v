// مدة صلاحية العرض بالأيام. يُخزَّن تاريخ الانتهاء في العرض، ويُعرض في المستند كمدة بالأيام فقط.

const dayMs = 24 * 60 * 60 * 1000;

function toUtc(value: string) {
  return Date.parse(`${value}T00:00:00.000Z`);
}

export function addDaysIso(start: string, days: number) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || !Number.isInteger(days) || days < 0) return "";
  return new Date(toUtc(start) + days * dayMs).toISOString().slice(0, 10);
}

export function daysBetween(start: string, end: string) {
  return Math.round((toUtc(end) - toUtc(start)) / dayMs);
}

// يكتب العدد بالعربية بصيغة مدة العرض: يوم، يومان، أيام، يومًا.
export function arabicDays(count: number) {
  if (count === 1) return "يوم";
  if (count === 2) return "يومان";
  if (count >= 3 && count <= 10) return `${count} أيام`;
  return `${count} يومًا`;
}
