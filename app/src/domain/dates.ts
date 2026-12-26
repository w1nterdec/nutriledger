/** 日期工具：本地日（YYYY-MM-DD）与日界偏移。
 *  跨零点补记：eaten_at 落本地时间，local_date 由日界偏移裁决，时区切换不串账。 */

export function localIso(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  const ss = String(date.getSeconds()).padStart(2, '0');
  return `${y}-${m}-${d}T${hh}:${mm}:${ss}`;
}

/** 日界偏移（分钟，0–360）：凌晨 3 点前算前一天时传 180 */
export function localDate(at: Date, boundaryMinutes = 0): string {
  const shifted = new Date(at.getTime() - boundaryMinutes * 60_000);
  const y = shifted.getFullYear();
  const m = String(shifted.getMonth() + 1).padStart(2, '0');
  const d = String(shifted.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDays(localDay: string, delta: number): string {
  const [y, m, d] = localDay.split('-').map((v) => Number.parseInt(v, 10));
  const base = new Date(y ?? 1970, (m ?? 1) - 1, d ?? 1);
  base.setDate(base.getDate() + delta);
  return localDate(base);
}

export function isFutureLocalDay(day: string, now = new Date()): boolean {
  return day > localDate(now);
}
