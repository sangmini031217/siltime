// 서고 순수 규칙: 모두의 표지 자리 배정, 이번 주 순위.
import { fillOrder } from "./coverRules.js";

/** 사람 ≥ 자리면 0…자리−1, 아니면 구간 가운데(예전 숲과 같은 식). */
export function assignSlots(slotCount, userCount) {
  const slots = Math.max(0, Math.floor(slotCount));
  const users = Math.max(0, Math.floor(userCount));
  if (slots === 0 || users === 0) return [];
  if (users >= slots) return Array.from({ length: slots }, (_, i) => i);
  return Array.from({ length: users }, (_, i) => Math.floor(((i + 0.5) * slots) / users));
}

/** 창 안 밑그림 칸 번호, 위 줄부터·같은 줄은 왼쪽부터. */
export function muralSlots(cells, stage) {
  return fillOrder(cells, stage).sort((a, b) => a - b);
}

/** 지금 주의 월요일(KST)을 YYYY-MM-DD 로. worker.js currentWeekStartKST 와 같다. */
export function currentWeekKeyKST(now = new Date()) {
  const kst = new Date(now.getTime() + 9 * 3600 * 1000);
  kst.setUTCDate(kst.getUTCDate() - ((kst.getUTCDay() + 6) % 7));
  return kst.toISOString().slice(0, 10);
}

export function weekSecondsOf(user, weekKey) {
  return user?.weekStart === weekKey ? Math.max(0, Number(user.weekFocusSeconds) || 0) : 0;
}

const total = (u) => Number(u?.totalFocusSeconds) || 0;

export function weekRank(users, now = new Date()) {
  const key = currentWeekKeyKST(now);
  return [...users].sort((a, b) => weekSecondsOf(b, key) - weekSecondsOf(a, key) || total(b) - total(a));
}

export function totalRank(users) {
  return [...users].sort((a, b) => total(b) - total(a));
}
