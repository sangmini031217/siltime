// 글 쓰는 동안만 흐르는 타이머 규칙. DOM 없음. 마지막 입력 시각(lastInputAt)을 기준으로 멈추고 끝냅니다.
import { createTimer, elapsedSeconds, pause, resume, finish, isValidTimer, MIN_SECONDS } from "./webTimer.js";

export const IDLE_PAUSE_MS = 120_000;
export const IDLE_END_MS = 1_800_000;

// 틱이 밀려도 입력 시점에 쉰 시간·긴 공백·장 바꿈을 직접 판정합니다. -> { timer, ended }
export function onInput(t, nowMs, chapterId, id) {
  const fresh = () => ({ ...createTimer(nowMs, chapterId, id), lastInputAt: nowMs });
  if (!t) return { timer: fresh(), ended: null };
  const gap = nowMs - t.lastInputAt;
  if (gap >= IDLE_END_MS) return { timer: fresh(), ended: finish(t, t.lastInputAt) };
  if (t.chapterId !== chapterId) return { timer: fresh(), ended: endNow(t, nowMs) };
  // 쉬었다 다시 치면 기록을 나눕니다: 앱은 한 기록의 시작~끝 전체에서 겹친 시간을 빼므로, 쉬는 동안 앱에서 집중하면 긴 한 기록이 통째로 사라질 수 있습니다.
  const resumed = gap >= IDLE_PAUSE_MS || t.pausedAt != null;
  if (resumed && elapsedSeconds(t, t.lastInputAt) >= MIN_SECONDS) return { timer: fresh(), ended: finish(t, t.lastInputAt) };
  let u = t;
  if (gap >= IDLE_PAUSE_MS) u = pause(u, t.lastInputAt);
  u = resume(u, Math.max(nowMs, u.pausedAt ?? nowMs)); // 거꾸로 가는 시계가 음수 시간을 더하지 않게
  return { timer: { ...u, lastInputAt: Math.max(t.lastInputAt, nowMs) }, ended: null };
}

export function idleStep(t, nowMs) {
  const none = { timer: t, action: "none", session: null };
  if (!t) return none;
  const gap = nowMs - t.lastInputAt;
  if (gap >= IDLE_END_MS) return { timer: null, action: "end", session: finish(t, t.lastInputAt) };
  if (gap >= IDLE_PAUSE_MS && t.pausedAt == null) return { timer: pause(t, t.lastInputAt), action: "pause", session: null };
  return none;
}

// nowMs 는 쓰지 않습니다(끝 시각은 항상 마지막 입력). 호출부 시그니처를 맞추려 남겨 둡니다.
export const endNow = (t, nowMs) => (t ? finish(t, t.lastInputAt) : null); // eslint-disable-line no-unused-vars

export const isValidTypingTimer = (t) => isValidTimer(t) && Number.isFinite(t.lastInputAt);

/**
 * 다른 탭이 같은 타이머를 이어 쓰거나 끝냈을 수 있어, 쓰기 전에 저장소 쪽(stored)과 맞춥니다. -> { timer, drop }
 * 같은 id 면 마지막 입력이 늦은 쪽, 저장소가 비었거나 다른 id 면 다른 탭이 끝냈거나 바꾼 것이라 내 것은 버립니다(drop).
 * written=false(이 탭의 마지막 쓰기가 실패)면 저장소에 내 것이 없는 게 당연하니 내 것을 그대로 씁니다.
 */
export function reconcileTimer(mine, stored, written = true) {
  const s = isValidTypingTimer(stored) ? stored : null;
  if (!mine) return { timer: s, drop: false };
  if (!written) return { timer: mine, drop: false };
  if (!s || s.id !== mine.id) return { timer: s, drop: true };
  return { timer: s.lastInputAt > mine.lastInputAt ? s : mine, drop: false };
}
