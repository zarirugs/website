export const timeZone = "Asia/Kolkata";
export const weeklyLimit = 4;
export const categoryLimit = 2;
const day = 86400000;
const indiaOffset = 19800000;

export function indiaDay(time) {
  return new Date(Date.parse(time) + indiaOffset).toISOString().slice(0, 10);
}

export function indiaWeek(time) {
  const local = new Date(Date.parse(time) + indiaOffset);
  local.setUTCHours(0, 0, 0, 0);
  local.setUTCDate(local.getUTCDate() - (local.getUTCDay() + 6) % 7);
  const start = local.getTime() - indiaOffset;
  return { start, end: start + 7 * day };
}
