// 웹 집필실 타이머의 순수 규칙. DOM 없음.
import { todayKey } from "./bookWriting.js";

export const MIN_SECONDS = 60;
export const TIMER_KEY = "siltime:web-timer";
export const OUTBOX_KEY = "siltime:web-outbox";
export const CHAPTER_KEY = "siltime:studio-chapter";
export const UNCATEGORIZED = "uncategorized";
/** 이만큼 켜져 있던 타이머는 잊고 둔 것일 수 있어 "기록하지 않고 닫기"를 보여 줍니다(12시간). */
export const LONG_SECONDS = 43_200;

export const isLongTimer = (t, nowMs) => elapsedSeconds(t, nowMs) >= LONG_SECONDS;

/** 장 선택 목록. 앱이 보내는 미분류·기타는 빼고 미분류를 한 번만 붙입니다(기타는 앱이 장으로 읽지 않음). */
export const chapterOptions = (categories) => [
  ...(categories ?? []).filter((c) => c.id !== UNCATEGORIZED && c.id !== "other").map((c) => [c.id, c.name]),
  [UNCATEGORIZED, "미분류"],
];

export const createTimer = (nowMs, chapterId, id = crypto.randomUUID()) =>
  ({ id, chapterId, startedAt: nowMs, pausedAt: null, pausedMs: 0 });

export const pause = (t, nowMs) => (t.pausedAt == null ? { ...t, pausedAt: nowMs } : t);

export const resume = (t, nowMs) =>
  t.pausedAt == null ? t : { ...t, pausedAt: null, pausedMs: t.pausedMs + Math.max(0, nowMs - t.pausedAt) };

export const elapsedSeconds = (t, nowMs) =>
  Math.max(0, Math.floor(((t.pausedAt ?? nowMs) - t.startedAt - t.pausedMs) / 1000));

export function finish(t, nowMs) {
  const end = t.pausedAt == null ? t : resume(t, nowMs); // 멈춘 채 끝내도 끝 시각은 nowMs
  const focusSeconds = elapsedSeconds(end, nowMs);
  if (focusSeconds < MIN_SECONDS) return null;
  return {
    id: t.id,
    startedAt: new Date(t.startedAt).toISOString(),
    endedAt: new Date(nowMs).toISOString(),
    focusSeconds,
    categoryId: t.chapterId === UNCATEGORIZED ? null : t.chapterId,
  };
}

// 저장소 조회 자체가 throw 하는 브라우저도 있어 기본값 조회까지 try 안에서 합니다.
export function loadJSON(key, storage) {
  try { return JSON.parse((storage ?? globalThis.localStorage).getItem(key)); } catch { return null; }
}
/** 저장했으면 true(저장소가 막히거나 가득 차면 false). */
export function saveJSON(key, value, storage) {
  try { (storage ?? globalThis.localStorage).setItem(key, JSON.stringify(value)); return true; } catch { return false; }
}
export function removeKey(key, storage) {
  try { (storage ?? globalThis.localStorage).removeItem(key); return true; } catch { return false; }
}

export function outboxAfterSend(outbox, id, status) {
  const gone = status === 200 || status === 201 || status === 400;
  return { outbox: gone ? outbox.filter((s) => s.id !== id) : outbox, dropped: status === 400 };
}

/** 집필실 끝내기 결과 한 줄. what = "코딩 2분", notes = 보내는 중 생긴 안내(409·연결 끊김 등). */
export function finishMessage({ what, sent, linked, notes = "" }) {
  const head = sent ? `${what}을 기록했어요` : `${what}을 보내지 못했어요${linked ? ". 다시 보내기를 눌러 주세요" : ""}`;
  return [head, notes].filter(Boolean).join(" · ");
}

/**
 * 서버 웹 기록 편지함으로 바꿉니다. 받기 시작한 뒤 이 탭이 보낸 기록(서버 목록에 아직 없음)은 남기고,
 * 받기 전부터 알던 기록이 서버에 없으면 앱이 가져가 트리에 들어간 것이라 뺍니다(오늘 합계를 두 번 세지 않게).
 */
export function mergeInbox(server, local, knownBefore) {
  const ids = new Set(server.map((s) => s.id));
  return [...server, ...local.filter((s) => !ids.has(s.id) && !knownBefore.has(s.id))];
}

export function todaySeconds({ treeTodaySeconds = 0, inbox = [], outbox = [], today, current = 0 }) {
  const seen = new Set();
  let sum = treeTodaySeconds + current;
  for (const s of [...inbox, ...outbox]) {
    if (seen.has(s.id) || todayKey(new Date(s.endedAt)) !== today) continue;
    seen.add(s.id);
    sum += s.focusSeconds;
  }
  return sum;
}

export function isAppFocusing(res, seedId) {
  const state = res?.statuses?.[seedId]?.state;
  return state === "focusing" || state === "paused";
}

// 저장소에서 꺼낸 타이머는 손상됐을 수 있습니다. 숫자·문자 모양이 맞을 때만 이어 씁니다.
export const isValidTimer = (t) =>
  Boolean(t) && typeof t.id === "string" && typeof t.chapterId === "string" &&
  Number.isFinite(t.startedAt) && Number.isFinite(t.pausedMs) &&
  (t.pausedAt === null || Number.isFinite(t.pausedAt));
