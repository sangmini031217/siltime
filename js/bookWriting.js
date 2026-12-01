/**
 * bookWriting.js — 책 펼치기의 글쓰기 규칙 (순수 함수 + 연결 저장소)
 *
 * 앱 `BookRules` 와 같은 값이 나와야 합니다. 앱·웹이 같은 면을 고쳐 409 가 나면 둘 다 이 규칙으로 합칩니다.
 */

const LINK_KEY = "siltime:web-link";

/** 서버 글에 내 글을 이어 붙입니다. 이미 들어 있으면(끝이 같으면) 그대로. */
export function mergeText(server, mine) {
  if (mine === "" || server === mine || server.endsWith(`\n\n${mine}`)) return server;
  return `${server}\n\n${mine}`;
}

/** 저장하지 못한 글 백업(탭 닫기·오프라인·403). 면마다 하나. */
export const unsavedKey = (seedId, chapterId, day) => `siltime:unsaved:${seedId}:${chapterId}:${day}`;

/** 백업을 서버 글에 되살린 본문. 이미 서버에 들어 있으면 null. 백업이 서버 글을 이어 쓴 것이면 그대로. */
export function restoreUnsaved(server, backup) {
  if (typeof backup !== "string" || backup === "") return null;
  if (server.startsWith(backup) || server.endsWith(`\n\n${backup}`)) return null;
  if (backup.startsWith(server)) return backup;
  return mergeText(server, backup);
}

/** 지난 날의 면은 굳습니다(덧붙이기만). `YYYY-MM-DD` 문자열 비교. */
export const isFrozen = (day, today) => day < today;

/** 기기(로컬) 날짜 `YYYY-MM-DD`. */
export function todayKey(date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

/**
 * `pagesOf` 결과에 글만 있는 날을 끼우고, 각 면에 `writing` 을 붙입니다.
 * 서버가 `{ hidden: true }` 로 준 면은 `writing.hidden`.
 */
export function withWriting(pages, book) {
  const byDay = new Map(pages.map((p) => [p.day, p]));
  const written = book?.pages ?? {};
  for (const day of Object.keys(written)) {
    if (!byDay.has(day)) byDay.set(day, { day, sessions: [], seconds: 0, weeds: 0 });
  }
  return [...byDay.values()]
    .sort((a, b) => (a.day < b.day ? -1 : 1))
    .map((p) => {
      const w = written[p.day];
      return { ...p, writing: { body: w?.body ?? "", rev: w?.rev ?? 0, addenda: w?.addenda ?? [], hidden: Boolean(w?.hidden) } };
    });
}

/* ── 연결 (localStorage 는 막혀 있을 수 있어 늘 try/catch) ── */

export function readLink() {
  try {
    const link = JSON.parse(localStorage.getItem(LINK_KEY));
    return link?.seedId && link?.webKey ? link : null;
  } catch { return null; }
}

export function saveLink(link) {
  try { localStorage.setItem(LINK_KEY, JSON.stringify({ seedId: link.seedId, webKey: link.webKey })); } catch { /* 저장 불가: 이번 방문만 */ }
}

export function clearLink() {
  try { localStorage.removeItem(LINK_KEY); } catch { /* 무시 */ }
}

/** 로컬 개발 호스트인가. 개발자 모드(코드 없이 입장)는 여기서만 존재합니다. */
export function isDevHost(hostname) {
  return typeof hostname === "string" && (["localhost", "127.0.0.1", "[::1]"].includes(hostname) || hostname.endsWith(".localhost"));
}

// 실제 연결(LINK_KEY)과 섞이지 않는 별도 키. 로컬 샘플 데이터만 엽니다.
const DEV_KEY = "siltime.devMode";
export const readDev = () => { try { return localStorage.getItem(DEV_KEY) === "1"; } catch { return false; } };
export function saveDev(on) {
  try { on ? localStorage.setItem(DEV_KEY, "1") : localStorage.removeItem(DEV_KEY); } catch { /* 무시 */ }
}

// 세션 줄의 8번째 값(companions 위치)으로 함께한 친구 이름을 찾습니다. 없거나 범위 밖이면 null.
export function companionName(tree, session) {
  const i = session?.[7];
  const name = Number.isInteger(i) ? tree?.companions?.[i]?.nickname : null;
  return typeof name === "string" && name ? name : null;
}

// 마지막 글자가 받침 있는 한글이면 "과", 아니면 "와" (한글이 아니면 "와").
export function withParticle(raw) {
  const name = String(raw).trim();
  const code = name.charCodeAt(name.length - 1) - 0xac00;
  return name + (code >= 0 && code <= 11171 && code % 28 !== 0 ? "과" : "와");
}
