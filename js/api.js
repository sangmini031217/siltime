/**
 * api.js — Cloudflare Worker 통신 레이어
 *
 * 화면 코드가 fetch / 타임아웃 / 폴백을 직접 다루지 않게 한 겹 감쌉니다.
 * 설계 원칙 두 가지:
 *
 *   1. 화면은 절대 비어 있지 않다.
 *      Worker 가 없거나 죽어 있으면 mockData 로 폴백합니다. 졸업작품 시연
 *      중에 네트워크가 끊겨도 갤러리와 랭킹이 그대로 보입니다.
 *
 *   2. 폴백은 숨기지 않는다.
 *      모든 결과가 `source: "live" | "mock"` 을 달고 나오므로, 화면이
 *      "샘플 데이터" 배지를 정직하게 띄울 수 있습니다.
 */

import { API_BASE_URL, API_ENDPOINTS, REQUEST_TIMEOUT_MS } from "./config.js";
import {
  getMockCommunityFeed,
  getMockCommunityStats,
  getMockTree,
  getMockTreeFor,
} from "./mockData.js";

/**
 * @typedef {Object} ApiResult
 * @property {any} data 응답 본문 (실패 시 목 데이터)
 * @property {"live"|"mock"} source 어디서 온 데이터인지
 * @property {string|null} error 실패 사유 (성공이면 null)
 */

/* ─────────────────────────── 공통 fetch ─────────────────────────── */

/**
 * 타임아웃이 붙은 JSON fetch.
 *
 * @param {string} url
 * @param {RequestInit} [options]
 * @returns {Promise<any>}
 */
async function fetchJSON(url, options = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const response = await fetch(url, {
      mode: "cors",
      cache: "no-store",
      ...options,
      headers: { Accept: "application/json", ...(options.headers ?? {}) },
      signal: controller.signal,
    });

    if (!response.ok) {
      throw new Error(`HTTP ${response.status} ${response.statusText}`.trim());
    }
    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}

/** 오류를 사람이 읽을 수 있는 한 줄로 */
function describe(error) {
  if (error?.name === "AbortError") return "요청 시간 초과";
  return String(error?.message ?? "알 수 없는 오류");
}

/**
 * 조회 후 실패하면 목 데이터로 폴백합니다.
 *
 * @param {() => Promise<any>} load 실제 조회
 * @param {() => any} fallback 목 데이터 생성
 * @returns {Promise<ApiResult>}
 */
async function withFallback(load, fallback) {
  try {
    const data = await load();
    return { data, source: "live", error: null };
  } catch (error) {
    return { data: fallback(), source: "mock", error: describe(error) };
  }
}

/* ─────────────────────────── 트리 ─────────────────────────── */

/**
 * `GET /api/tree/:seedId`
 *
 * @param {string} seedId
 * @returns {Promise<ApiResult>}
 */
export function fetchTree(seedId) {
  return withFallback(
    () => fetchJSON(API_ENDPOINTS.tree(seedId)),
    // 샘플 유저를 조회했다면 그 사람의 샘플 전적을, 아니면 대표 샘플 나무를 줍니다.
    () => getMockTreeFor(seedId) ?? getMockTree(),
  );
}

/* ─────────────────────────── 커뮤니티 ─────────────────────────── */

/**
 * `GET /api/community/feed`
 *
 * 정렬은 서버에 넘기되, 폴백 경로에서는 클라이언트가 직접 정렬합니다.
 * 그래서 Worker 가 없어도 [최신순 / 인기순] 필터가 실제로 동작합니다.
 *
 * @param {Object} [params]
 * @param {"recent"|"popular"} [params.sort]
 * @param {number} [params.limit]
 * @returns {Promise<ApiResult>}
 */
export function fetchCommunityFeed({ sort = "recent", limit } = {}) {
  return withFallback(
    async () => {
      const payload = await fetchJSON(API_ENDPOINTS.feed({ sort, limit }));
      // Worker 가 { users: [...] } 로 감싸든 배열을 바로 주든 받아들입니다.
      return Array.isArray(payload) ? payload : (payload?.users ?? []);
    },
    () => sortFeed(getMockCommunityFeed(), sort, limit),
  );
}

/**
 * `GET /api/community/stats`
 *
 * @returns {Promise<ApiResult>}
 */
export function fetchCommunityStats() {
  return withFallback(
    () => fetchJSON(API_ENDPOINTS.communityStats()),
    () => getMockCommunityStats(),
  );
}

/**
 * `POST /api/tree/:seedId/like`
 *
 * 폴백이 없습니다. 좋아요는 "읽기"가 아니라 "쓰기"라서, 실패를 목 데이터로
 * 가리면 사용자는 올라갔다고 믿지만 서버에는 아무것도 남지 않습니다.
 * 실패는 실패로 돌려주고, 호출한 쪽이 낙관적 증가를 되돌립니다.
 *
 * @param {string} seedId
 * @returns {Promise<{ok: boolean, likes: number|null, error: string|null}>}
 */
export async function postLike(seedId) {
  try {
    const payload = await fetchJSON(API_ENDPOINTS.like(seedId), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ seedId }),
    });
    const likes = Number(payload?.likes);
    return {
      ok: true,
      likes: Number.isFinite(likes) ? likes : null,
      error: null,
    };
  } catch (error) {
    return { ok: false, likes: null, error: describe(error) };
  }
}

/* ─────────────────────────── 책 · 연결 ─────────────────────────── */

/**
 * 책·연결 호출. 상태 코드를 그대로 돌려줍니다(409 충돌 같은 응답 본문이 필요해서).
 * 열쇠 원문은 헤더로만 보내고 어디에도 남기지 않습니다.
 *
 * @returns {Promise<{ok:boolean, status:number, data:any}>} 네트워크 실패면 status 0
 */
async function bookCall(path, { method = "GET", body, headers = {}, keepalive = false } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const response = await fetch(`${API_BASE_URL}${path}`, {
      method,
      mode: "cors",
      cache: "no-store",
      headers: { Accept: "application/json", ...(body ? { "Content-Type": "application/json" } : {}), ...headers },
      body: body ? JSON.stringify(body) : undefined,
      keepalive, // 탭을 닫는 중의 저장도 끝까지 가게
      signal: controller.signal,
    });
    return { ok: response.ok, status: response.status, data: await response.json().catch(() => null) };
  } catch {
    return { ok: false, status: 0, data: null };
  } finally {
    clearTimeout(timer);
  }
}

const bookPath = (seedId, volume) => `/api/book/${encodeURIComponent(seedId)}/${volume}`;
const keyHeader = (link) => ({ "X-Web-Key": link.webKey });

/** `POST /api/link/redeem` — 6자리 코드를 열쇠로 바꿉니다. 성공 data: `{ seedId, webKey }` */
export const redeemLinkCode = (code) => bookCall("/api/link/redeem", { method: "POST", body: { code } });

/** `POST /api/link/pair` — QR 연결 요청을 엽니다. data: `{ id, poll, expiresIn }` */
export const openLinkPair = () => bookCall("/api/link/pair", { method: "POST", body: {} });

/** `POST /api/link/pair/:id/claim` — 앱이 허락했는지 묻습니다. data: `{ status: "waiting" }` 또는 `{ status: "linked", seedId, webKey }` */
export const claimLinkPair = (id, poll) => bookCall(`/api/link/pair/${id}/claim`, { method: "POST", body: { poll } });

/** `GET /api/book/:seed/:n` — 연결돼 있으면 열쇠를 함께 보내 내 글이 가려지지 않게 합니다. */
export const fetchBook = (seedId, volume, link) =>
  bookCall(bookPath(seedId, volume), {
    headers: link ? { "X-Viewer-Seed": link.seedId, ...keyHeader(link) } : {},
  });

/** `PUT .../:day` — 그날 본문 저장. 409 면 data.page 가 서버 쪽 면. */
export const saveBookPage = (seedId, volume, day, body, baseRev, link) =>
  bookCall(`${bookPath(seedId, volume)}/${day}`, { method: "PUT", body: { body, baseRev }, headers: keyHeader(link), keepalive: true });

/** `POST .../:day/addenda` */
export const addAddendum = (seedId, volume, day, text, today, link) =>
  bookCall(`${bookPath(seedId, volume)}/${day}/addenda`, { method: "POST", body: { day: today, text }, headers: keyHeader(link), keepalive: true });

/** `PUT .../visibility` */
export const setBookVisibility = (seedId, volume, visibility, link) =>
  bookCall(`${bookPath(seedId, volume)}/visibility`, { method: "PUT", body: { visibility }, headers: keyHeader(link) });

const webSessionsPath = (link) => `/api/web-sessions/${encodeURIComponent(link.seedId)}`;

/** 웹에서 끝낸 집중 기록을 앱 편지함에 넣습니다. 201 저장, 200 중복, 400 잘못됨, 403/409/413 거절. */
export const postWebSession = (link, session) =>
  bookCall(webSessionsPath(link), { method: "POST", body: session, headers: keyHeader(link), keepalive: true });

export const fetchWebSessions = (link) => bookCall(webSessionsPath(link), { headers: keyHeader(link) });

/** 웹에서 칠한 표지 칸을 앱 편지함에 넣습니다(`{ id, cells }`). 서버가 저장된 표지에 바로 칠하고, 앱이 다음 동기화 때 규칙대로 굳힙니다. */
export const postWebInk = (link, ink) =>
  bookCall(`/api/web-ink/${encodeURIComponent(link.seedId)}`, { method: "POST", body: ink, headers: keyHeader(link) });

/** 앱이 지금 집중 중인지 확인합니다. 응답은 `{ statuses: { SEED: {state}|null } }`. */
export const fetchFocusStatuses = (seedId) => bookCall(`/api/focus?seeds=${encodeURIComponent(seedId)}`);

/** `DELETE /api/link/:seed/keys/:id` — id 는 열쇠 sha256 의 앞 12 hex. 결과와 상관없이 호출 쪽이 로컬 연결을 지웁니다. */
export async function revokeOwnKey(link) {
  try {
    const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(link.webKey));
    const id = [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 12);
    return await bookCall(`/api/link/${encodeURIComponent(link.seedId)}/keys/${id}`, { method: "DELETE", headers: keyHeader(link) });
  } catch {
    return { ok: false, status: 0, data: null };
  }
}

/* ─────────────────────────── 정렬 (폴백 경로) ─────────────────────────── */

/**
 * 피드를 정렬하고 자릅니다. Worker 쪽 정렬과 같은 규칙입니다.
 *
 * @param {Array<Object>} users
 * @param {"recent"|"popular"} sort
 * @param {number} [limit]
 */
export function sortFeed(users, sort = "recent", limit) {
  const list = Array.isArray(users) ? users.slice() : [];

  if (sort === "popular") {
    // 좋아요 내림차순. 동수면 누적 시간이 많은 쪽을 올려 순서를 확정합니다.
    list.sort(
      (a, b) =>
        (b.likes ?? 0) - (a.likes ?? 0) ||
        (b.totalFocusSeconds ?? 0) - (a.totalFocusSeconds ?? 0),
    );
  } else {
    list.sort((a, b) => parseTime(b.syncedAt) - parseTime(a.syncedAt));
  }

  return typeof limit === "number" && limit > 0 ? list.slice(0, limit) : list;
}

function parseTime(value) {
  const time = Date.parse(value ?? "");
  return Number.isNaN(time) ? 0 : time;
}
