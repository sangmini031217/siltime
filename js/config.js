/**
 * config.js — SilTime Web Viewer 전역 설정
 * 모든 매직 넘버는 이 파일에서만 정의합니다.
 */

/* ── Backend (Cloudflare Worker) ────────────────────────────────────────── */

/** Cloudflare Worker 엔드포인트 (배포된 siltime-api). */
export const API_BASE_URL = "https://siltime-api.sm031217.workers.dev";

/** Worker 라우트 빌더 */
export const API_ENDPOINTS = Object.freeze({
  /** 단일 트리 조회 */
  tree: (seedId) => `${API_BASE_URL}/api/tree/${encodeURIComponent(seedId)}`,
  /** iOS 앱이 트리를 올리는 동기화 엔드포인트 */
  sync: () => `${API_BASE_URL}/api/tree/sync`,
  /** 좋아요 +1 */
  like: (seedId) => `${API_BASE_URL}/api/tree/${encodeURIComponent(seedId)}/like`,
  /** 갤러리 / 리더보드용 유저 목록 */
  feed: (params = {}) => {
    const query = new URLSearchParams(
      Object.entries(params).filter(([, value]) => value != null && value !== ""),
    ).toString();
    return `${API_BASE_URL}/api/community/feed${query ? `?${query}` : ""}`;
  },
  /** 전역 집계 통계 */
  communityStats: () => `${API_BASE_URL}/api/community/stats`,
  health: () => `${API_BASE_URL}/api/health`,
});

/** fetch 타임아웃 (ms) */
export const REQUEST_TIMEOUT_MS = 8000;

/* ── Mastery ────────────────────────────────────────────────────────────── */

/** 10,000시간 = 36,000,000초 */
export const MASTERY_TARGET_SECONDS = 36_000_000;
export const SECONDS_PER_HOUR = 3600;

/* ── 서재 단계 ───────────────────────────────────────────────────────── */

/**
 * 누적 집중 시간(hours)에 따른 서재 단계 (랭킹·분야별 진행에 쓰는 이름).
 * minHours 오름차순. id 는 예전 값을 그대로 둡니다 (저장된 값과의 호환).
 */
export const MILESTONE_STAGES = Object.freeze([
  { id: "seed", label: "첫 도트", minHours: 0, desc: "표지에 첫 도트를 찍었어요." },
  { id: "sprout", label: "밑그림", minHours: 10, desc: "밑그림 위에 도트가 조금씩 올라가요." },
  { id: "cotyledon", label: "첫 색", minHours: 100, desc: "표지에 색이 보이기 시작해요." },
  { id: "sapling", label: "물든 표지", minHours: 500, desc: "표지 곳곳이 색으로 이어져요." },
  { id: "young-tree", label: "짙은 표지", minHours: 1000, desc: "표지의 3분의 1쯤 색이 올라갔어요." },
  { id: "mature-tree", label: "두꺼운 책들", minHours: 3000, desc: "한 권에 수백 시간이 담겨요." },
  { id: "elder-tree", label: "거의 다 칠함", minHours: 6000, desc: "칠할 칸이 얼마 남지 않았어요." },
  { id: "canopy", label: "다 칠한 표지", minHours: 10000, desc: "10,000시간, 표지를 다 칠했어요." },
]);

/* ── Tabs ───────────────────────────────────────────────────────────────── */

/** 사이드바 내비 항목. icon 은 24×24 viewBox 기준 SVG path 입니다. */
export const TABS = Object.freeze([
  {
    id: "overview",
    label: "종합",
    icon:
      "M13.5 1.515a3 3 0 0 0-3 0L3 5.845a2 2 0 0 0-1 1.732V21a1 1 0 0 0 1 1h6.5a1 1 0 0 0 1-1v-6h3v6a1 1 0 0 0 1 1H21a1 1 0 0 0 1-1V7.577a2 2 0 0 0-1-1.732l-7.5-4.33Zm-2 1.732a1 1 0 0 1 1 0L20 7.577V20h-4.5v-6a1 1 0 0 0-1-1h-5a1 1 0 0 0-1 1v6H4V7.577l7.5-4.33Z",
  },
  {
    id: "records",
    label: "기록",
    icon:
      "M3 3h18v2H3V3Zm0 5h18v2H3V8Zm0 5h12v2H3v-2Zm0 5h12v2H3v-2Zm15.5-5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7Zm0 2a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3Z",
  },
  {
    id: "categories",
    label: "카테고리",
    icon:
      "M3 3h8v8H3V3Zm2 2v4h4V5H5Zm8-2h8v8h-8V3Zm2 2v4h4V5h-4ZM3 13h8v8H3v-8Zm2 2v4h4v-4H5Zm8-2h8v8h-8v-8Zm2 2v4h4v-4h-4Z",
  },
  {
    id: "gallery",
    label: "모두의 서재",
    icon:
      "M12 21.35 10.55 20C5.4 15.36 2 12.28 2 8.5A5.5 5.5 0 0 1 12 5.09 5.5 5.5 0 0 1 22 8.5c0 3.78-3.4 6.86-8.55 11.5L12 21.35Zm0-2.7c4.35-3.94 7-6.35 7-10.15a3.5 3.5 0 0 0-6.36-2.01L12 7.5l-.64-1.01A3.5 3.5 0 0 0 5 8.5c0 3.8 2.65 6.21 7 10.15Z",
  },
]);

export const DEFAULT_TAB_ID = "overview";

/* ── Records (기록 탭) ──────────────────────────────────────────────────── */

/** "더 보기" 한 번에 노출할 행 수 */
export const RECORD_PAGE_SIZE = 12;



/* ── Community (갤러리 / 랭킹) ──────────────────────────────────────────── */

/** 갤러리 정렬 옵션 */
export const GALLERY_SORTS = Object.freeze([
  { id: "recent", label: "최신순" },
  { id: "popular", label: "인기순" },
]);

export const DEFAULT_GALLERY_SORT = "recent";

/** 갤러리 한 페이지에 노출할 카드 수 */
export const GALLERY_PAGE_SIZE = 12;

/** 리더보드에 표시할 최대 순위 */
export const LEADERBOARD_LIMIT = 10;

/** 좋아요 중복 방지용 localStorage 키 */
export const STORAGE_KEY_LIKED_SEEDS = "siltime:liked-seeds";

/* ── UI ─────────────────────────────────────────────────────────────────── */

export const STORAGE_KEY_LAST_SEED = "siltime:last-seed-id";
export const STORAGE_KEY_SEARCH_HISTORY = "siltime:search-history";

/** 검색 기록 최대 보관 개수 (핀 고정 항목은 별도로 유지) */
export const MAX_HISTORY_ITEMS = 8;

export const CONNECTION_STATE = Object.freeze({
  IDLE: "idle",
  LOADING: "loading",
  LIVE: "live",
  DEMO: "demo",
  ERROR: "error",
});

export const CONNECTION_LABEL = Object.freeze({
  idle: "대기 중",
  loading: "불러오는 중",
  live: "연결됨",
  demo: "샘플 데이터",
  error: "연결 실패",
});
