/**
 * app.js — 엔트리 포인트
 *
 * 첫 화면 "모두의 서고"(사람마다 책 한 권) → Seed ID 로 한 사람의 서재를 엽니다.
 * Cloudflare Worker 조회 → 실패 시 mockData(샘플 서재) 폴백 → 책장·통계·기록 갱신.
 */

import {
  API_ENDPOINTS,
  CONNECTION_LABEL,
  CONNECTION_STATE,
  DEFAULT_TAB_ID,
  REQUEST_TIMEOUT_MS,
  STORAGE_KEY_LAST_SEED,
  TABS,
} from "./config.js";
import { AnalyticsRenderer } from "./analytics.js";
import { claimLinkPair, fetchCommunityFeed, fetchCommunityStats, openLinkPair, redeemLinkCode, revokeOwnKey } from "./api.js";
import { runPairing } from "./qrLink.js";
import { BookReader } from "./bookReader.js";
import { MAX_CHARS, Studio, TRIAL_KEY } from "./studio.js";
import { entryView, trialStep, firstScreen } from "./entry.js";
import { findUsers } from "./search.js";
import { rankPool, rankRows, renderRankBoard } from "./rankBoard.js";
import { recentSessions, renderMatches } from "./matchList.js";
import { clearLink, isDevHost, readDev, readLink, saveDev, saveLink } from "./bookWriting.js";
import { GalleryRenderer } from "./gallery.js";
import { renderFieldMastery } from "./fieldMastery.js";
import { exportRecordsCsv, exportWorkbook } from "./dataExport.js";
import { exportReportImage, exportReportPdf } from "./reportExport.js";
import { dayKey, volumesOf } from "./pixelLibrary.js";
import { renderCoverHall } from "./hallView.js";
import { createCoverStore } from "./coverStore.js";
import { coverCaption, coverInfo } from "./coverRules.js";
import { coverElement } from "./coverView.js";
import { CoverInkDialog } from "./coverInk.js";
import { TIMER_KEY, loadJSON, removeKey } from "./webTimer.js";
import {
  getMockCommunityFeed,
  getMockCommunityStats,
  getMockTree,
  getMockTreeFor,
} from "./mockData.js";
import { RecordsRenderer } from "./recordsRenderer.js";
import { SearchHistory, normalizeSeedId } from "./searchHistory.js";
import {
  StatsRenderer,
  aggregateTree,
  formatCount,
  formatDate,
  formatHours,
  formatRelativeTime,
  normalizeHex,
  toFiniteNumber,
} from "./statsRenderer.js";

/* ─────────────────────────── DOM refs ─────────────────────────── */

const $ = (id) => document.getElementById(id);

const dom = {
  // 검색
  form: $("seed-form"),
  seedInput: $("seed-input"),
  seedClear: $("seed-clear"),
  loadButton: $("load-button"),
  badge: $("connection-badge"),
  demoToggle: $("demo-toggle"),
  hint: $("seed-hint"),

  // 내 라이브러리
  historyList: $("history-list"),
  historyClear: $("history-clear"),

  // 허어로
  owner: $("tree-owner"),
  seedLabel: $("tree-seed"),
  heroHours: $("hero-hours"),
  heroVolumes: $("hero-volumes"),
  heroSessions: $("hero-sessions"),
  heroDays: $("hero-days"),

  // 책장
  shelfHost: $("shelf-host"),
  shelfCount: $("shelf-count"),
  coverInfo: $("cover-info"),
  coverVolumes: $("cover-volumes"),
  shelfNote: $("shelf-note"),
  pinButton: $("pin-button"),
  exportMenu: $("export-menu"),
  exportMenuButton: $("export-menu-button"),
  exportMenuLabel: $("export-menu-label"),
  exportMenuList: $("export-menu-list"),
  copyLinkButton: $("copy-link-button"),
  studioButton: $("studio-button"),
  refreshButton: $("refresh-button"),
  lastUpdated: $("last-updated"),

  // 섹션 합계
  summaryTotal: $("summary-total"),
  categoryTotal: $("category-total"),

  // 내비 / 패널
  navList: $("nav-list"),
  gotoRecords: $("goto-records"),
  panels: {
    overview: $("panel-overview"),
    records: $("panel-records"),
    categories: $("panel-categories"),
    gallery: $("panel-gallery"),
    ranking: $("panel-ranking"),
  },

  // 커뮤니티
  rankingSource: $("ranking-source"),

  // 랜딩 (첫 화면)
  landingForm: $("landing-form"),
  landingPicks: $("landing-picks"),
  landingInput: $("landing-input"),
  landingDemo: $("landing-demo"),
  landingLink: $("landing-link"),
  landingUnlink: $("landing-unlink"),
  landingStats: $("landing-stats"),
  landingError: $("landing-error"),
  landingRecentSection: $("landing-recent-section"),
  landingRecent: $("landing-recent"),

  // 모두의 서고
  hallBody: $("hall-body"),
  hallEmpty: $("hall-empty"),
  hallStatus: $("hall-status"),
  hallSampleToggle: $("hall-sample-toggle"),
  tip: $("shelf-tip"),
};

const statsRenderer = new StatsRenderer({
  masteryPercent: $("mastery-percent"),
  masteryFill: $("mastery-fill"),
  masteryHours: $("mastery-hours"),
  masteryRemaining: $("mastery-remaining"),
  masteryProgress: $("mastery-progress"),
  breakdownTotal: $("breakdown-total"),
  stackBar: $("stack-bar"),
  chipList: $("chip-list"),
  summaryGrid: $("summary-grid"),
  categoryTableBody: $("category-table-body"),
});

/** 분야별 10,000시간 카드 */
const fieldMasteryEls = {
  list: $("field-mastery"),
  count: $("field-mastery-count"),
};

const recordsRenderer = new RecordsRenderer({
  list: $("records-list"),
  countLabel: $("records-count"),
  moreButton: $("records-more"),
  heatmap: $("records-heatmap"),
  previewList: $("recent-list"),
  onOpenDay: (day, button) => openDay(day, button),
});

/** 표지: 샘플은 들고 있는 트리, 실제는 서버. 받은 표지는 다시 그려도 남습니다. */
const fetchCoverTree = async (seedId) => getMockTreeFor(seedId) ?? fetchTree(seedId);
// 서고와 모두의 서재는 따로 둡니다(다시 그릴 때 disconnect 하는 쪽이 다름). 받은 표지·진행 중 요청은 나눠, 같은 사람을 두 번 받지 않습니다.
const sharedCovers = { cache: new Map(), pending: new Map() };
const hallCovers = createCoverStore({ fetchTree: fetchCoverTree, shared: sharedCovers });
const galleryCovers = createCoverStore({ fetchTree: fetchCoverTree, shared: sharedCovers });
const rankCovers = createCoverStore({ fetchTree: fetchCoverTree, shared: sharedCovers }); // 첫 화면 순위표의 작은 표지(서고와 따로 놓아 서로 disconnect 하지 않게)

const galleryRenderer = new GalleryRenderer({
  coverStore: galleryCovers,
  grid: $("gallery-grid"),
  sortBar: $("gallery-sort"),
  countLabel: $("gallery-count"),
  moreButton: $("gallery-more"),
  statusLabel: $("gallery-status"),
  onOpenSeed: (seedId) => openSeedFromCommunity(seedId),
});

const analyticsRenderer = new AnalyticsRenderer({
  leaderboardBody: $("leaderboard-body"),
  globalSummary: $("global-summary"),
  categoryShare: $("category-share"),
  percentileCard: $("percentile-card"),
  percentileValue: $("percentile-value"),
  percentileRank: $("percentile-rank"),
  percentileFill: $("percentile-fill"),
  percentileMarker: $("percentile-marker"),
  comparisonChart: $("comparison-chart"),
  comparisonCaption: $("comparison-caption"),
  onOpenSeed: (seedId) => openSeedFromCommunity(seedId),
});

const bookReader = new BookReader({
  dialog: $("reader"),
  title: $("reader-title"),
  range: $("reader-range"),
  spread: $("reader-spread"),
  prev: $("reader-prev"),
  next: $("reader-next"),
  pos: $("reader-pos"),
  close: $("reader-close"),
  lock: $("reader-lock"),
  status: $("reader-status"),
});

const searchHistory = new SearchHistory();

/* ─────────────────────────── State ─────────────────────────── */

const state = {
  connection: CONNECTION_STATE.IDLE,
  demoMode: false,
  inFlight: null,
  tree: null,
  /** 지금 서재의 권들 (`volumesOf`) */
  volumes: [],
  seedId: "",
  loadedAt: null,
  exporting: false,

  /** 첫 화면 서고(모두의 표지·이번 주 베스트) 데이터 */
  hall: {
    users: [],
    stats: null,
    source: null, // "live" | "mock"
    sample: false, // 샘플 서고 미리보기 중인지
    loadedAt: 0,
    loading: false,
  },
  activeTab: DEFAULT_TAB_ID,

  /** 커뮤니티 피드/통계를 한 번만 불러오기 위한 캐시 */
  community: {
    users: [],
    stats: null,
    source: null,
    /** 불러온 쪽 "sample" | "live". 샘플 모드와 실제 모드의 피드가 섞이지 않게 바뀌면 다시 불러옵니다. */
    mode: null,
    loading: false,
    loaded: false,
  },
};

/* ─────────────────────────── Networking ─────────────────────────── */

/**
 * Cloudflare Worker 에서 트리 익스포트 JSON 을 가져옵니다.
 * @param {string} seedId
 * @returns {Promise<object>}
 */
async function fetchTree(seedId) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const response = await fetch(API_ENDPOINTS.tree(seedId), {
      method: "GET",
      headers: { Accept: "application/json" },
      mode: "cors",
      cache: "no-store",
      signal: controller.signal,
    });

    if (!response.ok) {
      const error = new Error(`HTTP ${response.status}`);
      error.status = response.status;
      throw error;
    }
    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}

/* ─────────────────────────── Normalization ─────────────────────────── */

/**
 * 외부 JSON 을 렌더러가 기대하는 형태로 정규화합니다.
 * 잘못된 값은 조용히 보정하고, 최소 구조는 항상 보장합니다.
 */
function normalizeTree(raw, fallbackSeedId = "") {
  const source = raw && typeof raw === "object" ? raw : {};
  const payload = source.tree && typeof source.tree === "object" ? source.tree : source;

  const categories = (Array.isArray(payload.categories) ? payload.categories : []).map(
    (category, index) => ({
      id: String(category?.id ?? `category-${index}`),
      name: String(category?.name ?? "미분류"),
      colorHex: normalizeHex(category?.colorHex),
      focusSeconds: Math.max(0, toFiniteNumber(category?.focusSeconds)),
    }),
  );

  const companions = (Array.isArray(payload.companions) ? payload.companions : [])
    .slice(0, 100)
    .map((c) => ({
      seedId: String(c?.seedId ?? ""),
      nickname: typeof c?.nickname === "string" ? c.nickname.slice(0, 30) : "",
    }));

  // 세션 한 건 = [시작, 끝, 초, 성장 초, 분야 위치, 얼룩, 권]. 형식이 틀린 줄은 버립니다.
  const sessions = (Array.isArray(payload.sessions) ? payload.sessions : [])
    .filter((row) => Array.isArray(row) && row.length >= 7 && row.slice(0, 7).every(Number.isFinite))
    .map((row) => {
      const base = row.slice(0, 7).map((v) => Math.round(v));
      // 8번째 값 = companions 위치. 범위 밖이면 버립니다.
      return Number.isInteger(row[7]) && row[7] >= 0 && row[7] < companions.length ? [...base, row[7]] : base;
    })
    .sort((a, b) => a[1] - b[1]);
  const volumes = (Array.isArray(payload.volumes) ? payload.volumes : []).slice(0, 60).map((v) => ({
    hex: typeof v?.hex === "string" ? normalizeHex(v.hex) : null,
    progress: Math.min(Math.max(toFiniteNumber(v?.progress, 1), 0), 1),
    start: toFiniteNumber(v?.start, 0) || null,
    end: toFiniteNumber(v?.end, 0) || null,
  }));

  const categoryTotal = categories.reduce((sum, c) => sum + c.focusSeconds, 0);
  const globalFocusSeconds = Math.max(
    0,
    toFiniteNumber(payload.globalFocusSeconds, categoryTotal),
  );

  return {
    schemaVersion: String(payload.schemaVersion ?? "unknown"),
    seedId: String(payload.seedId ?? fallbackSeedId ?? "—"),
    ownerNickname: String(payload.ownerNickname ?? payload.nickname ?? "익명 사용자"),
    exportedAt: typeof payload.exportedAt === "string" ? payload.exportedAt : null,
    globalFocusSeconds,
    sessionCount: Math.max(0, toFiniteNumber(payload.sessionCount)),
    activeDays: Math.max(0, toFiniteNumber(payload.activeDays)),
    longestStreakDays: Math.max(0, toFiniteNumber(payload.longestStreakDays)),
    categories,
    sessions,
    companions,
    volumes,
    // 표지: 형식 검사·보정은 coverInfo 가 합니다.
    cover: typeof payload.cover === "string" ? payload.cover : null,
    coverStage: payload.coverStage,
    bonusDots: payload.bonusDots,
  };
}

/* ─────────────────────────── Rendering ─────────────────────────── */

function setConnection(nextState, detail = "") {
  state.connection = nextState;
  dom.badge.className = `badge badge--${nextState}`;
  dom.badge.textContent = CONNECTION_LABEL[nextState] ?? nextState;
  if (detail) dom.hint.textContent = detail;
}

function renderTree(tree) {
  state.tree = tree;
  document.body.classList.add("has-tree");
  state.seedId = normalizeSeedId(tree.seedId);
  state.loadedAt = new Date().toISOString();

  // 집계는 app 에서 직접 계산합니다 (StatsRenderer.render 의 반환값에 의존하지 않도록)
  const summary = aggregateTree(tree);
  statsRenderer.render(tree);
  renderFieldMastery(fieldMasteryEls, tree.categories);

  dom.owner.textContent = tree.ownerNickname;
  dom.seedLabel.textContent = tree.seedId;
  dom.heroHours.textContent = formatHours(tree.globalFocusSeconds);
  dom.heroSessions.textContent = formatCount(summary.sessionCount, "회");
  dom.heroDays.textContent = formatCount(summary.activeDays, "일");
  renderShelf(tree);

  dom.summaryTotal.textContent = formatHours(tree.globalFocusSeconds);
  dom.categoryTotal.textContent = formatHours(tree.globalFocusSeconds);

  recordsRenderer.setTree(tree);
  renderMatches(document.getElementById("matches"), recentSessions(tree));
  renderOwnerRank();

  // 백분위·비교 그래프는 "지금 보고 있는 유저"를 기준으로 그립니다.
  analyticsRenderer.setCurrentTree(tree);

  syncPinButton();
  syncExportButtons();
  syncStudioButton();
  updateLastUpdatedLabel();
  // 모두의 서재·랭킹 탭을 보던 중 샘플↔실제가 바뀌었으면 그 모드의 피드로 다시 그립니다.
  if (state.activeTab === "gallery" || state.activeTab === "ranking") loadCommunity();
}

function renderEmpty() {
  state.tree = null;
  document.body.classList.remove("has-tree");
  state.seedId = "";
  state.loadedAt = null;

  statsRenderer.clear();
  renderFieldMastery(fieldMasteryEls, []);

  dom.owner.textContent = "데이터 없음";
  dom.seedLabel.textContent = "—";
  dom.heroHours.textContent = "0시간";
  dom.heroVolumes.textContent = "0";
  dom.heroSessions.textContent = "0회";
  dom.heroDays.textContent = "0일";
  state.volumes = [];
  dom.shelfHost.replaceChildren();
  dom.shelfCount.textContent = "칠한 칸 0";
  dom.coverInfo.textContent = "";
  dom.coverVolumes.replaceChildren();
  dom.shelfNote.textContent = "";

  dom.summaryTotal.textContent = "0시간";
  dom.categoryTotal.textContent = "0시간";

  recordsRenderer.clear();
  analyticsRenderer.setCurrentTree(null);

  syncPinButton();
  syncExportButtons();
  syncStudioButton();
  updateLastUpdatedLabel();
}

function setBusy(busy) {
  dom.loadButton.disabled = busy;
  dom.loadButton.textContent = busy ? "조회 중" : "검색";
  dom.refreshButton.disabled = busy;
  document.body.classList.toggle("is-loading", busy);
}

/** "3분 전 갱신" 표시. 30초 간격으로 자동 갱신됩니다. */
function updateLastUpdatedLabel() {
  if (!state.loadedAt) {
    dom.lastUpdated.textContent = "아직 불러오지 않았어요";
    return;
  }
  const relative = formatRelativeTime(state.loadedAt);
  const exported = state.tree?.exportedAt
    ? ` · 내보낸 날짜 ${formatDate(state.tree.exportedAt)}`
    : "";
  dom.lastUpdated.textContent = `${relative} 갱신${exported}`;
}

/* ─────────────────────────── 책장 · 책 펼치기 ─────────────────────────── */

const rangeFormat = new Intl.DateTimeFormat("ko-KR", { year: "numeric", month: "long", day: "numeric" });

/** 서재 주인의 큰 표지. 표지를 누르면 마지막 권, 아래 권 버튼으로 지난 권을 펼칩니다. */
function renderShelf(tree) {
  const volumes = volumesOf(tree);
  state.volumes = volumes;
  const info = coverInfo(tree);
  const filled = formatCount(info.filled.size);
  const last = volumes.at(-1);

  const button = document.createElement("button");
  button.type = "button";
  button.className = "cover-open";
  button.append(coverElement({ info, size: "large", label: `${tree.ownerNickname}의 표지, 칠한 칸 ${filled}` }));
  if (last) {
    button.setAttribute("aria-label", `표지. ${bookLabel(last)}`);
    button.addEventListener("click", () => openVolume(last, null, button));
  } else button.disabled = true;
  dom.shelfHost.replaceChildren(button);

  dom.coverVolumes.replaceChildren(
    ...volumes.map((volume) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "cover-volumes__btn";
      b.textContent = `${volume.index}권`;
      b.setAttribute("aria-label", bookLabel(volume));
      b.addEventListener("click", () => openVolume(volume, null, b));
      return b;
    }),
  );
  dom.shelfCount.textContent = `칠한 칸 ${filled}`;
  dom.heroVolumes.textContent = filled;
  dom.coverInfo.textContent = coverCaption(info);
  dom.shelfNote.textContent = last?.sessions?.length ? "" : "이 서재는 아직 날짜별 기록을 올리지 않았어요.";
}

function bookLabel(volume) {
  const range =
    volume.sessions?.length
      ? `, ${rangeFormat.format(volume.sessions[0][0] * 1000)}부터`
      : "";
  const status = volume.progress < 1 ? ` 쓰는 중 ${Math.floor(volume.progress * 100)}%` : "";
  return `${volume.index}권${status}${range}. 펼치기`;
}

/** 기록 목록에서 날짜를 눌렀을 때: 그 날이 든 권을 그 날짜로 펼칩니다. */
function openDay(day, opener) {
  const volume = state.volumes.find((v) => v.sessions?.some((s) => dayKey(s[1]) === day));
  if (volume) openVolume(volume, day, opener);
}

/** 책 펼치기. 쓰는 중인 권(진행 < 100% 인 마지막 권)만 오늘 면을 쓸 수 있습니다. */
function openVolume(volume, day, opener) {
  const last = state.volumes.at(-1);
  bookReader.open(state.tree, volume, day, opener, {
    seedId: state.seedId,
    demo: state.demoMode,
    writing: volume === last && volume.progress < 1,
  });
}

/* ─────────────────────────── 내 서재 연결 ─────────────────────────── */

const linkDialog = $("link-dialog");
const linkInput = $("link-code");
const linkError = $("link-error");

/** 연결돼 있으면 "내 서재 열기"/"연결 끊기", 아니면 "내 서재 연결". */
function renderLinkButtons() {
  const link = readLink();
  dom.landingLink.textContent = link ? "내 서재 열기" : "내 서재 연결";
  dom.landingUnlink.hidden = !link;
  syncStudioButton();
}

/* ─────────────────────────── 내 서재 · 쓰기 · 화면 이동 ─────────────────────────── */

const studioEl = $("studio");
const studio = new Studio(studioEl);
const studioSide = $("studio-side");
const studioBar = document.querySelector(".studio__bar");
const timerChip = document.querySelector(".timer-chip");
const headerActions = document.querySelector(".site-header__actions");
const themeButton = $("theme-toggle");
const themeHome = { parent: themeButton.parentNode, next: themeButton.nextSibling };
const studioBody = studioSide.parentNode;
// 연결 끊기(와 개발자 모드 끄기)는 작업 공간 목차 아래에 둡니다. 첫 화면은 검색·순위만.
$("studio-side-foot").prepend(dom.landingUnlink);
studioSide.addEventListener("click", (event) => {
  const view = event.target.closest("[data-go]")?.dataset.go;
  if (view) go(view);
});
const reportEl = document.querySelector(".report");
const reportAside = document.querySelector(".report__aside");
const trialAside = $("studio-trial");
const trialDialog = $("trial-dialog");
/** 연 쓰기: entryView 의 "home" | "sample-home"(내 서재 맨 위 편집기) | "trial"(쓰기 화면 전체), 내 서재를 받는 중이면 "loading", 닫혀 있으면 null */
let writerMode = null;
const inHome = () => writerMode === "home" || writerMode === "sample-home";

/** 지금 [내 서재]를 누르면 열 화면. 실제 연결이 개발자 모드보다 우선합니다. */
function homeModeNow() {
  const link = readLink();
  return entryView({ hasLink: Boolean(link), seedParam: null, dev: devOn() && !link });
}

/** 지금 연 서재가 내 것인지: 연결한 내 seed, 또는 개발자 모드의 대표 샘플. 다른 사람 서재에는 편집기를 두지 않습니다. */
function isMine() {
  const link = readLink();
  if (link) return !state.demoMode && state.seedId === normalizeSeedId(link.seedId);
  return devOn() && state.demoMode && state.seedId === normalizeSeedId(getMockTree().seedId);
}

/**
 * 쓰기 화면 하나를 옮겨 답니다(Studio 는 하나). "home": 서재 맨 위(장·면 목록은 왼쪽 칸),
 * "page": 위 막대 아래 전체(체험), null: 제자리로.
 */
function placeStudio(where) {
  const body = document.body.classList;
  // 2026-11-30: 내 서재·체험 모두 노션 같은 전체 화면 작업 공간(위 막대·첫 화면·서재는 CSS 가 숨김).
  // 예전 "서재 맨 위 편집기"(is-home) 배치는 쓰지 않고, 둘 다 화면 전체 쓰기(is-studio)로 엽니다.
  body.remove("is-home");
  body.toggle("is-studio", where != null);
  body.toggle("is-workspace", where != null);
  dom.tip.before(studioEl);
  studioBody.prepend(studioSide);
  // 타이머 칩은 위 막대가 숨는 동안 종이 오른쪽 위(쓰기 막대)로 옮겨 답니다(요소는 그대로라 studio 가 계속 채움).
  if (where != null) studioBar.append(timerChip); else headerActions.before(timerChip);
  // 테마 단추도 작업 공간에서는 목차 맨 아래(노션의 사이드바 아래 줄)로
  if (where != null) $("studio-side-foot").append(themeButton); else themeHome.parent.insertBefore(themeButton, themeHome.next);
  paintWorkspaceHead(where);
  placeStrip();
  trialAside.hidden = where !== "page";
  studioEl.classList.toggle("is-trial", where === "page");
  syncStudioButton();
  syncNav();
}

/** 작업 공간 목차 머리: 작은 표지 + "○○의 책". 체험이면 "체험 책". */
function paintWorkspaceHead(where) {
  const name = document.getElementById("ws-name");
  const cover = document.getElementById("ws-cover");
  if (!name || !cover || where == null) return;
  const tree = where === "home" ? state.tree : null;
  name.textContent = tree ? `${tree.ownerNickname}의 책${state.demoMode ? " (샘플)" : ""}` : where === "page" ? "체험 책" : "내 책";
  cover.replaceChildren(coverElement({ info: tree ? coverInfo(tree) : null, size: "small", label: "내 책 표지" }));
  // 노션의 페이지 아이콘 자리: 큰 제목 위에 내 표지
  document.getElementById("ws-page-icon")?.replaceChildren(coverElement({ info: tree ? coverInfo(tree) : null, size: "small", label: "내 책 표지" }));
  document.getElementById("ink-open").hidden = !tree; // 칠하기는 내 서재(샘플 포함)에서만, 체험 쓰기에는 없음
}

/* 표지 칠하기: 칠하면 지금 보는 내 서재의 표지·칠한 칸 수를 바로 바꿉니다(서버도 저장된 표지에 바로 칠함). */
const coverInk = new CoverInkDialog(document.getElementById("ink-dialog"), {
  onPainted(ink) {
    if (!state.tree) return;
    state.tree = { ...state.tree, coverInk: ink };
    renderShelf(state.tree);
    paintWorkspaceHead("home");
  },
});
document.getElementById("ink-open").addEventListener("click", () => {
  if (state.tree) coverInk.open({ tree: state.tree, link: state.demoMode ? null : readLink(), sample: state.demoMode });
});

/** 폰의 내 서재는 서재 주인 줄(내보내기·링크 복사)을 맨 아래에 보여 줘서, Tab 순서도 맞게 DOM 에서 서재 뒤로 옮깁니다. */
const profileStrip = document.querySelector(".profile-strip");
const PHONE = window.matchMedia("(max-width: 767px)");
function placeStrip() {
  if (document.body.classList.contains("is-home") && PHONE.matches) reportEl.after(profileStrip);
  else reportEl.before(profileStrip);
}
PHONE.addEventListener("change", placeStrip);

/** [내 서재]: 연결했으면 내 서재 + 편집기, 개발자 모드면 샘플 서재 + 편집기, 아니면 체험 쓰기. 이미 있으면 편집기로 갑니다. */
async function openHome() {
  const mode = homeModeNow();
  if (mode === writerMode) {
    state.inFlight = null; // 받던 남의 서재가 늦게 와도 내 서재를 덮지 않게(마지막 누름이 이김)
    setBusy(false);
    window.scrollTo(0, 0);
    return studio.focus();
  }
  await leaveWriter();
  if (mode === "trial") {
    writerMode = mode;
    document.body.classList.remove("is-landing");
    dom.tip.hidden = true;
    placeStudio("page");
    return studio.open({ link: null, tree: null, trial: true });
  }
  setActiveTab("overview");
  if (mode === "sample-home") return loadDemo("", { home: true });
  const link = readLink();
  if (isMine()) return mountHome("home"); // 이미 연 서재가 내 것
  // 장 목록 없이 열면 이어 쓰던 장의 타이머가 끝나 버리므로, 트리를 받은 뒤에 엽니다(받는 동안 남의 서재는 비웁니다).
  resetReport();
  enterReport();
  writerMode = "loading";
  placeStudio("home");
  studio.loading("불러오는 중…");
  await loadSeed(link.seedId, { home: true }); // 받으면 syncHome 이 편집기를 엽니다. 못 받으면 loadSeed 가 첫 화면에 이유를 알립니다.
}

/** 서재를 그린 뒤: 내 서재면 맨 위에 편집기, 아니면 닫습니다. home=false 면 편집기를 달지 않습니다(랭킹·남의 서재에서 다시 불러오기). */
function syncHome(home = true) {
  if (home && isMine()) mountHome(homeModeNow());
  else if (writerMode !== "trial") leaveWriter();
}

function mountHome(mode) {
  if (mode === writerMode) return studio.setTree(state.tree); // 다시 불러옴: 오늘 합계·면 목록만 새로(글·타이머 그대로)
  writerMode = mode;
  placeStudio("home");
  if (mode === "sample-home") return studio.open({ link: null, tree: state.tree, sample: true });
  studio.open({ link: readLink(), tree: state.tree, sample: false });
  offerTrial();
}

/** 쓰기를 떠납니다. 편집기는 바로 숨기고, 쓰던 글 저장이 끝난 뒤에 닫습니다. */
async function leaveWriter() {
  if (!writerMode) return;
  writerMode = null;
  document.body.classList.remove("is-home", "is-studio", "is-workspace");
  placeStrip();
  syncStudioButton();
  syncNav();
  await studio.flush();
  if (writerMode) return; // 기다리는 동안 다시 왔습니다
  studio.close();
  placeStudio(null);
}

/** 위 막대에서 지금 화면을 표시합니다. 다른 사람 서재를 보는 중이면 표시하지 않습니다. */
function syncNav() {
  const body = document.body.classList;
  // 쓰기 공간·남의 서재에서는 표시하지 않고, 첫 화면이면 [랭킹]에 표시합니다.
  const now = body.contains("is-home") || body.contains("is-studio") ? "" : body.contains("is-landing") ? "hall" : "";
  for (const el of document.querySelectorAll("[data-go]")) {
    if (el.dataset.go === now) el.setAttribute("aria-current", "page"); else el.removeAttribute("aria-current");
  }
}

/** 위 막대 화면 이동. 랭킹은 편집기 없이 순위만 봅니다(내 서재의 편집기는 닫고 저장을 마침). */
function go(view) {
  if (view === "home") return openHome();
  if (view === "hall") return showLanding();
  if (view === "hall-shelf") { // 첫 화면의 모두의 서재 구역으로
    showLanding();
    return document.getElementById("hall")?.scrollIntoView({ block: "start" });
  }
  if (writerMode === "loading") { // 받던 내 서재가 늦게 와도 순위 위에 편집기를 달지 않게
    state.inFlight = null;
    setBusy(false);
  }
  if (devOn() && !readLink() && !state.demoMode) loadDemo("", { home: false }); // 개발자 모드 순위는 샘플만(서버에 묻지 않음)
  leaveWriter();
  enterReport();
  setActiveTab("ranking");
}

document.querySelector(".site-header").addEventListener("click", (event) => {
  const view = event.target.closest("[data-go]")?.dataset.go;
  if (view) go(view);
});
$("trial-link").addEventListener("click", () => openLinkDialog());
$("trial-sample").addEventListener("click", () => loadDemo());

/** 체험 글을 오늘 면에 붙일지 한 번 묻습니다. "attach" | "discard" | ""(Esc) */
function askTrial() {
  trialDialog.returnValue = "";
  trialDialog.showModal();
  return new Promise((resolve) => trialDialog.addEventListener("close", () => resolve(trialDialog.returnValue), { once: true }));
}

/**
 * 연결한 쓰기 화면을 열 때마다: 남은 체험 글이 있으면 오늘 면에 붙일지 묻습니다.
 * 체험 글은 버리거나, 붙인 글이 서버에 저장됐을 때만 지웁니다(Esc·새로고침·저장 실패면 다음에 다시 물음).
 */
async function offerTrial() {
  await studio.loaded;
  const body = studio.todayBody();
  if (writerMode !== "home" || body == null) return; // 글을 못 받았으면 다음에 엽니다
  const draft = loadJSON(TRIAL_KEY);
  const step = trialStep(draft, body, MAX_CHARS);
  if (step === "done") return removeKey(TRIAL_KEY);
  if (step === "too-long") return studio.say("체험 글이 길어 오늘 면에 붙이지 못했어요 · 이 브라우저에 남겨 뒀어요");
  if (step !== "ask" || trialDialog.open) return;
  const answer = await askTrial();
  if (writerMode !== "home") return; // 묻는 동안 떠났으면 다음에 다시
  if (answer === "discard") removeKey(TRIAL_KEY);
  if (answer === "attach") studio.attach(draft, () => removeKey(TRIAL_KEY));
}

/** 연결한 뒤: 방금 친 체험 글까지 저장하고 내 서재를 엽니다(붙일지는 offerTrial 이 묻습니다). */
async function afterLink() {
  if (writerMode === "trial") await studio.flush();
  openHome();
}

/** 서재의 "쓰기"는 내 서재(편집기가 있을 때)에서만 보이고, 누르면 편집기로 갑니다. */
function syncStudioButton() {
  dom.studioButton.hidden = !inHome();
}

dom.studioButton.addEventListener("click", () => studio.focus());

const LINK_ERRORS_TOO_MANY = "연결된 브라우저가 너무 많아요. 앱에서 정리한 뒤 다시 해 주세요.";

function openLinkDialog() {
  linkInput.value = "";
  linkError.textContent = "";
  linkDialog.showModal();
  startQrPairing();
}

/* ── QR 연결: 대화상자가 열려 있는 동안만 묻고, 닫히거나 새 QR 을 받으면 앞의 것은 멈춥니다 ── */
const linkQr = $("link-qr");
const linkQrStatus = $("link-qr-status");
const linkQrRenew = $("link-qr-renew");
const QR_ERRORS = {
  expired: "QR 시간이 지났어요. 새 QR을 받아 주세요.",
  too_many: LINK_ERRORS_TOO_MANY,
  network: "QR을 만들지 못했어요. 인터넷을 확인하고 새 QR을 받아 주세요.",
};
let pairRun = 0;
let qrToString = null;

async function startQrPairing() {
  const run = ++pairRun;
  linkQr.replaceChildren();
  linkQrRenew.hidden = true;
  linkQrStatus.textContent = "QR을 만드는 중…";
  const result = await runPairing({
    open: openLinkPair,
    claim: claimLinkPair,
    wait: (ms) => new Promise((r) => setTimeout(r, ms)),
    alive: () => run === pairRun && linkDialog.open,
    show: async (url) => {
      qrToString ??= (await import(new URL("./vendor/qrcode.min.js", import.meta.url).href)).toString;
      const svg = await qrToString(url, { type: "svg", margin: 2, color: { dark: "#1E1B18", light: "#F5EFE4" } });
      if (run !== pairRun) return;
      linkQr.innerHTML = svg; // 라이브러리가 만든 SVG(우리가 넘긴 주소만 담김)
      linkQrStatus.textContent = "휴대폰으로 찍으면 저절로 연결돼요. 3분 동안 쓸 수 있어요.";
    },
  }).catch(() => ({ error: "network" }));
  if (run !== pairRun || result.error === "stopped") return;
  if (result.error) {
    linkQr.replaceChildren();
    linkQrStatus.textContent = QR_ERRORS[result.error];
    linkQrRenew.hidden = false;
    return;
  }
  finishLink(result);
}

linkQrRenew.addEventListener("click", () => startQrPairing());

/** 6자리 코드·QR 어느 쪽으로든 열쇠를 받으면 여기서 저장하고 내 서재를 엽니다. */
function finishLink({ seedId, webKey }) {
  pairRun += 1; // 돌고 있는 QR 묻기를 멈춥니다
  saveLink({ seedId, webKey });
  saveDev(false); // 실제 연결이 생기면 개발자 모드(샘플)는 끕니다
  syncDev();
  linkDialog.close();
  renderLinkButtons();
  afterLink();
}

const LINK_ERRORS = {
  404: "코드가 맞지 않거나 만료됐어요. 앱에서 새 코드를 받아 주세요.",
  429: "시도가 너무 많아요. 잠시 뒤에 다시 해 주세요.",
  409: LINK_ERRORS_TOO_MANY,
};

dom.landingLink?.addEventListener("click", () => {
  const link = readLink();
  if (link) return loadSeed(link.seedId);
  openLinkDialog();
});
$("link-cancel")?.addEventListener("click", () => linkDialog.close());
$("link-form")?.addEventListener("submit", async (event) => {
  event.preventDefault();
  const code = linkInput.value.trim();
  if (!/^\d{6}$/.test(code)) {
    linkError.textContent = "숫자 6자리를 넣어 주세요.";
    return;
  }
  const submit = event.submitter;
  if (submit) submit.disabled = true;
  const res = await redeemLinkCode(code);
  if (submit) submit.disabled = false;
  if (!res.ok) {
    linkError.textContent = LINK_ERRORS[res.status] ?? "연결하지 못했어요. 잠시 뒤에 다시 해 주세요.";
    return;
  }
  finishLink(res.data);
});
/* ── 개발자 모드: 로컬 개발 호스트에서만 켤 수 있습니다 (그 밖에서는 UI·경로 모두 없음) ──
 * 켜 두면 새로고침해도 샘플 서재로 들어오는 "샘플 모드"입니다. 서고·모두의 서재·랭킹도 샘플만 씁니다. */

/** 개발자 모드가 켜져 있는지. 로컬 개발 호스트가 아니면 저장된 값이 있어도 꺼진 것으로 봅니다. */
const devOn = () => isDevHost(location.hostname) && readDev();

/** 개발자 모드 표시(헤더 배지·첫 화면 끄기 버튼). 로컬 개발 호스트에서만 만들어집니다. */
const devUi = [];
function syncDev() {
  for (const el of devUi) el.hidden = !devOn();
}

/** 개발자 모드 끄기: 샘플 흔적(최근 본 샘플 서재·샘플 타이머)을 지우고 평소 첫 화면으로. */
async function exitDev() {
  saveDev(false);
  await leaveWriter(); // 샘플 쓰기 화면이 닫힌 뒤에 지워야 샘플 타이머가 다시 저장되지 않습니다
  removeKey(`${TIMER_KEY}:sample`);
  for (const item of searchHistory.list()) if (getMockTreeFor(item.seedId)) searchHistory.remove(item.seedId);
  renderHistory();
  state.hall.sample = false;
  syncDev();
  resetReport();
  showLanding();
}

if (isDevHost(location.hostname)) {
  // 실제 연결이 있으면 그쪽이 우선입니다.
  const enterDev = () => { if (readLink()) return; saveDev(true); syncDev(); openHome(); };
  const mkBtn = (text) => Object.assign(document.createElement("button"), { type: "button", className: "btn btn--outline btn--label", textContent: text });

  const badge = mkBtn("개발자 모드 끄기");
  badge.classList.add("dev-badge");
  dom.badge.before(badge);
  const landingOff = mkBtn("개발자 모드 끄기");
  dom.landingUnlink?.after(landingOff);
  devUi.push(badge, landingOff);
  for (const el of devUi) el.addEventListener("click", exitDev);

  const dlgBtn = mkBtn("개발자로 들어가기 (코드 없이)");
  dlgBtn.classList.add("link-dialog__dev");
  $("link-cancel")?.before(dlgBtn);
  dlgBtn.addEventListener("click", () => { linkDialog.close(); enterDev(); });

  syncDev(); // 켜 둔 개발자 모드도 첫 화면에서 시작하고, [내 책 열기]가 homeModeNow(entryView)로 샘플 작업 공간을 엽니다
}
// 서버의 내 열쇠를 먼저 지워 보고(실패해도 무관), 이 브라우저의 연결을 지웁니다.
dom.landingUnlink?.addEventListener("click", async () => {
  const link = readLink();
  // 작업 공간에서 끊으면 쓰던 글을 먼저 저장하고 닫은 뒤 열쇠를 지웁니다(열쇠부터 지우면 마지막 글이 403 으로 이 브라우저에 남음).
  if (document.body.classList.contains("is-workspace")) { await leaveWriter(); showLanding(); }
  if (link) await revokeOwnKey(link);
  clearLink();
  renderLinkButtons();
});

/**
 * 커뮤니티 피드와 전역 통계를 불러옵니다.
 *
 * 갤러리와 랭킹이 같은 데이터를 쓰므로 한 번만 받아 두 렌더러에 나눠 줍니다.
 * 탭을 왕복할 때마다 네트워크를 때리지 않도록 `loaded` 로 한 번만 돕니다.
 *
 * @param {boolean} [force] 캐시를 무시하고 다시 불러옵니다 (갱신 버튼용).
 */
async function loadCommunity(force = false) {
  const mode = state.demoMode ? "sample" : "live";
  if (state.community.loading) return;
  if (state.community.loaded && state.community.mode === mode && !force) return;

  state.community.loading = true;

  // 샘플 모드는 서버에 묻지 않고 샘플만 씁니다(실제 피드와 섞지 않음).
  // 실제 모드의 두 요청은 서로 의존하지 않으므로 병렬로 보냅니다.
  const [feedResult, statsResult] = mode === "sample"
    ? [{ data: getMockCommunityFeed(), source: "mock" }, { data: getMockCommunityStats(), source: "mock" }]
    : await Promise.all([fetchCommunityFeed({ sort: galleryRenderer.sortId }), fetchCommunityStats()]);

  // 기다리는 동안 샘플↔실제가 바뀌었으면 버리고 지금 모드로 다시 불러옵니다.
  if (mode !== (state.demoMode ? "sample" : "live")) {
    state.community.loading = false;
    loadCommunity();
    return;
  }

  state.community.users = Array.isArray(feedResult.data) ? feedResult.data : [];
  state.community.stats = statsResult.data ?? null;
  // 둘 중 하나라도 폴백이면 화면은 "샘플"로 표시합니다. 일부만 실데이터인
  // 상태를 실데이터라고 말하면 숫자의 출처를 오해하게 됩니다.
  state.community.source =
    feedResult.source === "live" && statsResult.source === "live" ? "live" : "mock";
  state.community.mode = mode;
  state.community.loaded = true;
  state.community.loading = false;

  galleryRenderer.setUsers(state.community.users);
  analyticsRenderer.setData({
    users: state.community.users,
    stats: state.community.stats,
  });
  analyticsRenderer.setCurrentTree(state.tree);

  if (dom.rankingSource) {
    dom.rankingSource.textContent =
      state.community.source === "live" ? "실시간 데이터" : "샘플 데이터";
  }
}

/**
 * 갤러리 카드나 리더보드 행에서 "전적 보기"를 눌렀을 때.
 *
 * 검색창을 채우고 내 전적 탭으로 이동한 뒤 조회합니다. 탭을 먼저 바꾸는
 * 이유는 조회 중 로딩 상태가 보여야 할 화면이 그쪽이기 때문입니다.
 *
 * @param {string} seedId
 */
function openSeedFromCommunity(seedId) {
  const id = normalizeSeedId(seedId);
  if (!id) return;

  dom.seedInput.value = id;
  dom.seedClear.hidden = false;
  setActiveTab("overview");
  loadSeed(id);
}

/* ─────────────────────────── 사이드바 내비 ─────────────────────────── */

function buildNav() {
  const fragment = document.createDocumentFragment();
  TABS.forEach((tab) => {
    const li = document.createElement("li");

    const button = document.createElement("button");
    button.type = "button";
    button.className = "nav__item";
    button.id = `tab-${tab.id}`;
    button.dataset.tabId = tab.id;
    button.setAttribute("role", "tab");
    button.setAttribute("aria-selected", String(tab.id === state.activeTab));
    button.setAttribute("aria-controls", `panel-${tab.id}`);

    if (tab.icon) {
      const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      svg.setAttribute("viewBox", "0 0 24 24");
      svg.setAttribute("aria-hidden", "true");
      const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
      path.setAttribute("d", tab.icon);
      path.setAttribute("fill", "currentColor");
      svg.append(path);
      button.append(svg);
    }

    const label = document.createElement("span");
    label.textContent = tab.label;
    button.append(label);

    li.append(button);
    fragment.append(li);
  });
  dom.navList.replaceChildren(fragment);
}

function setActiveTab(tabId) {
  if (!dom.panels[tabId]) return;
  state.activeTab = tabId;

  dom.navList.querySelectorAll(".nav__item").forEach((button) => {
    button.setAttribute("aria-selected", String(button.dataset.tabId === tabId));
  });

  Object.entries(dom.panels).forEach(([id, panel]) => {
    panel.hidden = id !== tabId;
  });
  syncNav();

  // 커뮤니티 탭은 처음 열 때만 불러옵니다.
  // 캔버스가 있는 갤러리는 숨겨진 동안 그려 두면 폭이 0 이라 깨지므로,
  // 보이게 된 다음에 렌더가 일어나야 합니다.
  if (tabId === "gallery" || tabId === "ranking") {
    loadCommunity();
  }
}

/* ─────────────────────────── 내 라이브러리 ─────────────────────────── */

function renderHistory() {
  const items = searchHistory.list();
  dom.historyList.replaceChildren();

  if (items.length === 0) {
    const empty = document.createElement("li");
    empty.className = "history-empty";
    empty.textContent = "찾아본 서재가 없어요";
    dom.historyList.append(empty);
    return;
  }

  const fragment = document.createDocumentFragment();
  items.forEach((item) => {
    const li = document.createElement("li");
    li.className = "history-item";

    const main = document.createElement("button");
    main.type = "button";
    main.className = "history-item__main";

    const text = document.createElement("span");
    text.className = "history-item__text";
    const seed = document.createElement("span");
    seed.className = "history-item__seed";
    seed.textContent = item.seedId;
    const meta = document.createElement("span");
    meta.className = "history-item__meta";
    meta.textContent = [item.nickname, formatRelativeTime(item.viewedAt)]
      .filter(Boolean)
      .join(" · ");
    text.append(seed, meta);
    main.append(text);

    main.addEventListener("click", () => {
      dom.seedInput.value = item.seedId;
      dom.seedClear.hidden = false;
      loadSeed(item.seedId);
    });

    const pin = document.createElement("button");
    pin.type = "button";
    pin.className = "history-item__action";
    pin.setAttribute("aria-pressed", String(item.pinned));
    pin.setAttribute("aria-label", item.pinned ? "즐겨찾기 해제" : "즐겨찾기 추가");
    pin.title = item.pinned ? "즐겨찾기 해제" : "즐겨찾기 추가";
    pin.innerHTML =
      '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1.6l1.86 3.77 4.16.6-3.01 2.93.71 4.14L8 11.09l-3.72 1.95.71-4.14L1.98 5.97l4.16-.6L8 1.6Z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/></svg>';
    pin.addEventListener("click", (event) => {
      event.stopPropagation();
      searchHistory.togglePin(item.seedId, item.nickname);
      renderHistory();
      syncPinButton();
    });

    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "history-item__action";
    remove.setAttribute("aria-label", "기록 삭제");
    remove.title = "기록 삭제";
    remove.innerHTML =
      '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4.4 4.4l7.2 7.2M11.6 4.4l-7.2 7.2" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>';
    remove.addEventListener("click", (event) => {
      event.stopPropagation();
      searchHistory.remove(item.seedId);
      renderHistory();
      syncPinButton();
    });

    li.append(main, pin, remove);
    fragment.append(li);
  });

  dom.historyList.append(fragment);
}

function syncPinButton() {
  const pinned = state.seedId ? searchHistory.isPinned(state.seedId) : false;
  dom.pinButton.setAttribute("aria-pressed", String(pinned));
  dom.pinButton.disabled = !state.seedId;
  const label = pinned ? "즐겨찾기에서 빼기" : "즐겨찾기에 추가";
  dom.pinButton.title = label;
  dom.pinButton.setAttribute("aria-label", label);
}

/* ─────────────────────────── 랜딩 / 리포트 전환 ─────────────────────────── */


/**
 * 첫 화면(랜딩)으로 돌아갑니다.
 *
 * OP.GG 처럼 "검색이 먼저"인 흐름을 위해, 전적 리포트 셸을 숨기고 큰 중앙
 * 검색창 + 집중의 숲 + 보조 콘텐츠(최근 검색 · 통계)를 보여줍니다.
 */
function showLanding() {
  const left = leaveWriter();
  state.inFlight = null; // 받던 서재가 늦게 와도 이 화면을 덮지 않게
  setBusy(false);
  document.body.classList.add("is-landing");
  syncNav();
  if (dom.landingError) dom.landingError.hidden = true;
  // 리포트가 비어 있도록 되돌려, 랜딩에서 리포트로 넘어갈 때 이전 잔상이 없게 합니다.
  resetReport();

  renderLandingRecent();
  renderLinkButtons();
  loadLandingHall();

  // 쓰기 화면이 닫힌 뒤에야 검색칸이 보여 포커스를 받습니다.
  left.then(() => { if (document.body.classList.contains("is-landing")) dom.landingInput?.focus({ preventScroll: true }); });
}

/** 서재 화면을 비우고 샘플 모드를 끕니다. */
function resetReport() {
  renderEmpty();
  setConnection(CONNECTION_STATE.IDLE, "공유된 친구 코드로 서재를 열어요.");
  dom.demoToggle.setAttribute("aria-checked", "false");
  state.demoMode = false;
}

/** 랜딩의 "최근 검색" 칩을 라이브러리에서 채웁니다. */
function renderLandingRecent() {
  if (!dom.landingRecent || !dom.landingRecentSection) return;

  const items = searchHistory.list().slice(0, 6);
  if (items.length === 0) {
    dom.landingRecentSection.hidden = true;
    dom.landingRecent.replaceChildren();
    return;
  }

  const fragment = document.createDocumentFragment();
  for (const item of items) {
    const chip = document.createElement("button");
    chip.type = "button";
    chip.className = "landing__recent-chip";
    const seed = document.createElement("b");
    seed.textContent = item.seedId;
    chip.append(seed);
    if (item.nickname) {
      const name = document.createElement("span");
      name.textContent = item.nickname;
      chip.append(name);
    }
    chip.addEventListener("click", () => {
      dom.seedInput.value = item.seedId;
      dom.seedClear.hidden = false;
      dom.landingInput.value = item.seedId;
      loadSeed(item.seedId);
    });
    fragment.append(chip);
  }
  dom.landingRecent.replaceChildren(fragment);
  dom.landingRecentSection.hidden = false;
}

/* ─────────────────────────── 모두의 서고 (첫 화면) ─────────────────────────── */

/** 같은 데이터를 다시 받아 오기 전까지 기다리는 시간 */
const HALL_REFRESH_MS = 60_000;

/** 서고에 꽂을 사람 수 상한. 서버 피드 상한과 같습니다. */
const HALL_FEED_LIMIT = 200;

/** 첫 화면 서고를 채웁니다. 1분 안에는 다시 받지 않습니다. */
async function loadLandingHall() {
  const info = state.hall;
  if (info.loading) return info.loading; // 받는 중이면 그 받기가 끝날 때까지(이름 검색이 빈 목록으로 찾지 않게)
  if (info.loadedAt && Date.now() - info.loadedAt < HALL_REFRESH_MS) {
    renderHallView();
    return;
  }

  let done;
  info.loading = new Promise((r) => (done = r));
  try {
    const [feedResult, statsResult] = await Promise.all([
      fetchCommunityFeed({ sort: "recent", limit: HALL_FEED_LIMIT }),
      fetchCommunityStats(),
    ]);
    info.users = Array.isArray(feedResult.data) ? feedResult.data : [];
    info.stats = statsResult.data ?? null;
    info.source = feedResult.source;
    info.loadedAt = Date.now();
  } finally {
    info.loading = false;
    done();
  }
  renderHallView();
}

/**
 * 실제 사용자가 이 수보다 적으면 서고가 휑해 보이지 않게 샘플 사용자를 뒤에 채웁니다.
 * 실제 사용자가 이만큼 모이면 샘플은 자동으로 빠집니다.
 */
const HALL_MIN_REAL_USERS = 10;

/**
 * 지금 보여줄 사용자와 통계. 사용자마다 `isSample` 을 달아 둡니다
 * (실제와 샘플이 섞이면 누른 책이 어느 쪽인지 알아야 하므로).
 */
function hallView() {
  const info = state.hall;
  const serverDown = info.source === "mock";
  const mark = (list, isSample) => (Array.isArray(list) ? list : []).map((user) => ({ ...user, isSample }));

  if (serverDown) {
    const users = mark(info.users, true);
    return { users, stats: info.stats, isSample: true, serverDown, realCount: 0, sampleCount: users.length };
  }

  // 샘플 미리보기·개발자 모드: 실제 피드는 섞지 않습니다.
  if (info.sample || devOn()) {
    const users = mark(getMockCommunityFeed(), true);
    return { users, stats: getMockCommunityStats(), isSample: true, serverDown, realCount: 0, sampleCount: users.length };
  }

  const real = mark(info.users, false);
  if (real.length >= HALL_MIN_REAL_USERS) {
    return { users: real, stats: info.stats, isSample: false, serverDown, realCount: real.length, sampleCount: 0 };
  }

  const realIds = new Set(real.map((user) => normalizeSeedId(user.seedId)));
  const filler = mark(getMockCommunityFeed(), true).filter(
    (user) => !realIds.has(normalizeSeedId(user.seedId)),
  );
  const users = [...real, ...filler].slice(0, HALL_FEED_LIMIT);
  // 통계 한 줄은 샘플을 더하지 않습니다: 실제가 있으면 실제 숫자만, 없으면 샘플 숫자에 "샘플"을 붙입니다.
  const stats = real.length > 0 ? info.stats ?? { userCount: real.length, totalFocusSeconds: real.reduce((sum, u) => sum + (Number(u.totalFocusSeconds) || 0), 0) } : getMockCommunityStats();
  return { users, stats, isSample: real.length === 0, serverDown, realCount: real.length, sampleCount: filler.length };
}

/** 서고 화면(모두의 표지, 평대, 상태 줄, 통계 한 줄)을 다시 그립니다. */
function renderHallView() {
  const { users, stats, isSample, serverDown, realCount, sampleCount } = hallView();

  renderCoverHall(dom.hallBody, users, {
    store: hallCovers,
    onOpen: (user) => openHallUser(user),
    onHover: (user, el) => showHallTip(user, el),
  });
  dom.hallEmpty.hidden = users.length > 0;
  renderBoard(users, stats);

  let status = "";
  if (serverDown) status = "서버에 연결하지 못해 샘플을 보여 드려요";
  else if (realCount > 0 && sampleCount > 0) status = `실제 서재 ${formatCount(realCount, "곳")} · 샘플 ${formatCount(sampleCount, "곳")}`;
  else if (isSample) status = `샘플 · 서재 ${formatCount(users.length, "곳")}`;
  else if (users.length > 0) status = `서재 ${formatCount(users.length, "곳")}의 책이 꽂혀 있어요`;
  dom.hallStatus.textContent = status;

  dom.hallSampleToggle.hidden = serverDown || devOn();
  dom.hallSampleToggle.textContent = state.hall.sample ? "실제 서재 보기" : "샘플로 미리보기";
  dom.hallSampleToggle.setAttribute("aria-pressed", String(state.hall.sample));

  if (dom.landingStats) {
    const count = Number(stats?.userCount ?? users.length) || 0;
    if (count > 0) {
      dom.landingStats.innerHTML = `${isSample ? "샘플 · " : ""}지금까지 <b>${formatCount(count, "명")}</b>이 <b>${formatHours(stats?.totalFocusSeconds ?? 0)}</b> 집중했어요`;
    } else {
      dom.landingStats.textContent = "첫 번째 책을 기다리고 있어요";
    }
  }
}

/** 전적 페이지 이름 아래 "이번 주 N위" — 모두의 서재 목록을 받아 둔 때만, 이번 주에 집중한 사람만. */
function renderOwnerRank() {
  const el = document.getElementById("tree-rank");
  if (!el) return;
  const row = state.hall.loadedAt ? rankRows(rankPool(hallView()), "week", new Date(), Infinity).find((r) => normalizeSeedId(r.seedId) === state.seedId) : null;
  el.hidden = !(row && row.weekSeconds > 0);
  if (!el.hidden) el.textContent = `이번 주 ${row.rank}위`;
}

/** 첫 화면 순위표: 이번 주 / 전체 (고른 쪽은 이 화면에서만 기억). */
function renderBoard(users, stats) {
  const host = document.getElementById("rank-board");
  if (!host) return;
  renderRankBoard(host, {
    users, stats, mode: state.hall.rankMode ?? "week", store: rankCovers,
    onOpen: (user) => user && openHallUser(user),
    onMode: (mode) => { state.hall.rankMode = mode; renderBoard(users, stats); },
  });
}

/** 책에 올리거나 포커스하면 닉네임·누적 시간 말풍선. */
function showHallTip(user, el) {
  const tip = dom.tip;
  if (!user || !el) {
    tip.hidden = true;
    return;
  }
  tip.textContent = `${user.nickname || user.seedId} · 누적 ${formatHours(user.totalFocusSeconds ?? 0)}${user.isSample ? " · 샘플" : ""}`;
  tip.hidden = false;
  const rect = el.getBoundingClientRect();
  const width = tip.offsetWidth;
  const left = Math.min(Math.max(8, rect.left + rect.width / 2 - width / 2), window.innerWidth - width - 8);
  tip.style.left = `${left}px`;
  tip.style.top = `${Math.max(8, rect.top - tip.offsetHeight - 6)}px`;
}

/** 서고에서 책을 골랐을 때: 그 사람의 서재로 넘어갑니다. */
function openHallUser(user) {
  dom.tip.hidden = true;
  // 실제와 샘플이 섞여 있으므로 화면 전체가 아니라 눌린 사람의 표시로 판단합니다.
  // 샘플 사용자는 서버에 없으므로 그 사람의 샘플 서재를 바로 엽니다.
  if (user.isSample) {
    loadDemo(user.seedId);
    return;
  }
  openSeedFromCommunity(user.seedId);
}

/** 랜딩을 걷어내고 서재 화면으로 진입합니다. 체험 쓰기 화면은 닫고, 내 서재 편집기는 서재를 그린 뒤 syncHome 이 정합니다. */
function enterReport() {
  if (writerMode === "trial") leaveWriter();
  document.body.classList.remove("is-landing");
  dom.tip.hidden = true;
  syncNav();
}

/* ─────────────────────────── Flows ─────────────────────────── */

/**
 * 샘플 서재 열기 (서버에 묻지 않음)
 *
 * @param {string} [seedId] 샘플 사람의 Seed ID. 샘플이면 그 사람의 서재를,
 *   아니면 대표 샘플 서재를 보여 줍니다.
 */
function loadDemo(seedId = "", { home = false } = {}) { // home=true 는 [내 책 열기]에서만(내 서재여도 검색·순위에서 열면 전적 페이지)
  enterReport();
  state.inFlight = null; // 기다리던 실제 조회가 있으면 버립니다
  setBusy(false);
  state.demoMode = true; // renderTree 가 샘플 모드로 그리도록 먼저
  const tree = normalizeTree(getMockTreeFor(seedId) ?? getMockTree());
  renderTree(tree);

  // 샘플도 "열어 본 서재"로 취급해 최근 본 서재에 남깁니다.
  searchHistory.add(tree.seedId, tree.ownerNickname);
  renderHistory();
  syncPinButton();

  setConnection(CONNECTION_STATE.DEMO, "샘플 서재를 보고 있어요. 앱에서 동기화한 실제 기록이 아니에요.");
  dom.demoToggle.setAttribute("aria-checked", "true");
  syncHome(home);
}

/** 서재를 불러오지 못한 이유를 한국어 한 줄로. 404 와 연결 실패를 나눕니다. */
function loadErrorText(error) {
  if (error?.status === 404) return "이 친구 코드로 된 서재가 없어요. 친구 코드를 다시 확인해 주세요.";
  if (error?.name === "AbortError") return "서버 응답이 늦어요. 잠시 뒤에 다시 해 주세요.";
  if (error?.status) return "서버에 문제가 있어 서재를 불러오지 못했어요. 잠시 뒤에 다시 해 주세요.";
  return "서버에 연결하지 못했어요. 인터넷 연결을 확인하고 다시 해 주세요.";
}

/** Seed ID 로 실데이터 조회. 실패하면 샘플로 바꾸지 않고 이유를 알려 줍니다. */
async function loadSeed(seedId, { home = false } = {}) {
  const trimmed = normalizeSeedId(seedId);
  if (!trimmed) {
    dom.hint.textContent = "친구 코드를 넣어 주세요.";
    if (document.body.classList.contains("is-landing")) showLandingError("친구 코드를 넣어 주세요.");
    else dom.seedInput.focus();
    return;
  }

  // 샘플 Seed 는 서버에 없으므로 묻지 않고 그 사람의 샘플 서재를 엽니다.
  if (getMockTreeFor(trimmed)) {
    loadDemo(trimmed, { home });
    return;
  }

  if (dom.landingError) dom.landingError.hidden = true;
  setBusy(true);
  setConnection(CONNECTION_STATE.LOADING, "서재를 불러오는 중…");

  const request = fetchTree(trimmed);
  state.inFlight = request;

  try {
    const raw = await request;
    if (state.inFlight !== request) return; // 최신 요청이 아니면 폐기

    const tree = normalizeTree(raw, trimmed);

    enterReport();
    state.demoMode = false;
    renderTree(tree);
    setConnection(CONNECTION_STATE.LIVE, "실제 데이터를 보고 있어요.");
    dom.demoToggle.setAttribute("aria-checked", "false");
    syncHome(home);

    saveLastSeed(trimmed);
    searchHistory.add(trimmed, tree.ownerNickname);
    renderHistory();
    syncPinButton();
  } catch (error) {
    if (state.inFlight !== request) return;

    // 남의 샘플 서재로 바꾸지 않습니다. 열린 서재가 없으면 첫 화면에, 있으면 그대로 두고 안내 줄에 알립니다.
    const message = loadErrorText(error);
    if (!state.tree) {
      showLanding();
      showLandingError(message);
    } else {
      setConnection(state.demoMode ? CONNECTION_STATE.DEMO : CONNECTION_STATE.LIVE, message);
    }
  } finally {
    if (state.inFlight === request) {
      state.inFlight = null;
      setBusy(false);
    }
  }
}

/** 첫 화면 검색 아래에 오류 한 줄. */
function showLandingError(message) {
  if (!dom.landingError) return;
  dom.landingError.textContent = message;
  dom.landingError.hidden = false;
}

/** 서재 다시 불러오기: 보던 화면 그대로(내 서재면 편집기 유지, 랭킹·남의 서재면 편집기 없이). */
function refresh() {
  const home = inHome();
  if (state.demoMode || !state.seedId) {
    // 보던 샘플 사람이 있으면 같은 사람을 다시 불러옵니다.
    loadDemo(state.seedId, { home });
    return;
  }
  loadSeed(state.seedId, { home });
}

async function copyShareLink() {
  const seedId = state.seedId || normalizeSeedId(dom.seedInput.value);
  const url = new URL(window.location.href);
  url.search = seedId ? `?seed=${encodeURIComponent(seedId)}` : "";

  try {
    if (!navigator.clipboard?.writeText) throw new Error("clipboard unavailable");
    await navigator.clipboard.writeText(url.toString());
    dom.copyLinkButton.textContent = "복사됨";
  } catch {
    dom.copyLinkButton.textContent = "복사 실패";
    dom.hint.textContent = `링크를 직접 복사해 주세요: ${url.toString()}`;
  } finally {
    setTimeout(() => {
      dom.copyLinkButton.textContent = "링크 복사";
    }, 1600);
  }
}

/* ─────────────────────────── Storage ─────────────────────────── */

function saveLastSeed(seedId) {
  try {
    localStorage.setItem(STORAGE_KEY_LAST_SEED, seedId);
  } catch {
    /* 프라이빗 모드 등에서 무시 */
  }
}

function readLastSeed() {
  try {
    return localStorage.getItem(STORAGE_KEY_LAST_SEED) ?? "";
  } catch {
    return "";
  }
}

/* ─────────────────────────── Events ─────────────────────────── */

dom.form.addEventListener("submit", (event) => {
  event.preventDefault();
  searchAndOpen(dom.seedInput.value);
});

/**
 * 친구 코드면 그 서재, 이름이면 모두의 서재 목록에서 찾습니다. 한 명이면 바로 열고,
 * 여럿이면 첫 화면 검색창 아래에 고르는 목록, 아무도 없으면 첫 화면에 알립니다.
 */
async function searchAndOpen(value) {
  dom.landingPicks.hidden = true;
  const code = findUsers([], value);
  if (code.kind === "code") return loadSeed(code.seedId);
  if (!state.hall.loadedAt) await loadLandingHall();
  const found = findUsers(hallView().users, value);
  if (found.kind === "names" && found.users.length === 1) return openHallUser(found.users[0]);
  if (!document.body.classList.contains("is-landing")) showLanding();
  if (dom.landingInput) dom.landingInput.value = value;
  if (found.kind === "none") return showLandingError(String(value ?? "").trim() ? "찾는 사람이 없어요" : "친구 코드나 이름을 넣어 주세요");
  dom.landingError.hidden = true;
  dom.landingPicks.replaceChildren(...found.users.map((user) => {
    const li = document.createElement("li");
    const b = document.createElement("button");
    b.type = "button";
    b.className = "search-picks__item";
    const name = document.createElement("b");
    name.textContent = user.nickname;
    const meta = document.createElement("span");
    meta.textContent = `${user.isSample ? "샘플 · " : ""}${user.seedId} · 누적 ${formatHours(Number(user.totalFocusSeconds) || 0)}`;
    b.append(name, meta);
    b.addEventListener("click", () => { dom.landingPicks.hidden = true; openHallUser(user); });
    li.append(b);
    return li;
  }));
  dom.landingPicks.hidden = false;
}

dom.seedInput.addEventListener("input", () => {
  dom.seedClear.hidden = dom.seedInput.value.length === 0;
});

dom.seedClear.addEventListener("click", () => {
  dom.seedInput.value = "";
  dom.seedClear.hidden = true;
  dom.seedInput.focus();
});

dom.historyClear.addEventListener("click", () => {
  searchHistory.clearUnpinned();
  renderHistory();
  syncPinButton();
});

dom.navList.addEventListener("click", (event) => {
  const button = event.target.closest(".nav__item");
  if (!button) return;
  setActiveTab(button.dataset.tabId);
});

dom.gotoRecords.addEventListener("click", () => setActiveTab("records"));

// 피처 밴드 등 어디서든 data-goto-tab 으로 탭을 전환할 수 있게 위임합니다.
document.addEventListener("click", (event) => {
  const trigger = event.target.closest?.("[data-goto-tab]");
  if (!trigger) return;
  setActiveTab(trigger.dataset.gotoTab);
});

dom.pinButton.addEventListener("click", () => {
  if (!state.seedId) return;
  searchHistory.togglePin(state.seedId, state.tree?.ownerNickname ?? "");
  renderHistory();
  syncPinButton();
});

dom.copyLinkButton.addEventListener("click", () => copyShareLink());

/* ─────────────────────────── 내보내기 메뉴 ─────────────────────────── */

/** 내보내기는 지금 연 서재가 있을 때만 켜집니다. */
function syncExportButtons() {
  const enabled = Boolean(state.tree);
  dom.exportMenuButton.disabled = !enabled || state.exporting;
  if (!enabled) setExportMenuOpen(false);
}

function exportMenuItems() {
  return [...dom.exportMenuList.querySelectorAll('[role="menuitem"]')];
}

/**
 * 메뉴가 화면 밖으로 나가지 않게 정렬합니다.
 * 기본은 버튼 오른쪽 끝에 맞추고, 그러면 왼쪽이 잘리는 좁은 화면에서는 왼쪽 끝에 맞춥니다.
 */
function alignExportMenu() {
  const list = dom.exportMenuList;
  list.classList.remove("is-align-left");
  if (list.getBoundingClientRect().left < 8) list.classList.add("is-align-left");
}

/** 메뉴를 열고 닫습니다. 열면 첫 항목에 포커스를 줍니다. */
function setExportMenuOpen(open, { focusFirst = false } = {}) {
  const isOpen = !dom.exportMenuList.hidden;
  if (open === isOpen) return;
  dom.exportMenuList.hidden = !open;
  dom.exportMenuButton.setAttribute("aria-expanded", String(open));
  if (open) alignExportMenu();
  if (open && focusFirst) exportMenuItems()[0]?.focus();
}

/** 선택한 형식으로 내보냅니다. 오래 걸리는 작업은 버튼에 진행 상태를 보여 줍니다. */
async function runExport(kind) {
  const tree = state.tree;
  if (!tree || state.exporting) return;

  if (kind === "pdf") {
    // 인쇄 창이 열리면 대상을 "PDF로 저장"으로 고르면 됩니다.
    dom.hint.textContent = "인쇄 창에서 대상을 'PDF로 저장'으로 골라 주세요.";
    exportReportPdf(tree);
    return;
  }

  state.exporting = true;
  const label = dom.exportMenuLabel.textContent;
  dom.exportMenuLabel.textContent = "만드는 중";
  syncExportButtons();
  try {
    if (kind === "image") {
      const result = await exportReportImage(tree);
      dom.hint.textContent = `리포트 이미지를 저장했어요 (${result.fileName})`;
    } else if (kind === "xlsx") {
      const result = exportWorkbook(tree);
      dom.hint.textContent = `엑셀 파일을 저장했어요 (${result.fileName} · 시트 ${result.sheets}개)`;
    } else if (kind === "csv") {
      const result = exportRecordsCsv(tree);
      dom.hint.textContent = `CSV 파일을 저장했어요 (${result.fileName} · ${formatCount(result.rows, "건")})`;
    }
  } catch {
    dom.hint.textContent = "파일을 만들지 못했어요. 잠시 뒤에 다시 해 주세요.";
  } finally {
    state.exporting = false;
    dom.exportMenuLabel.textContent = label;
    syncExportButtons();
  }
}

dom.exportMenuButton.addEventListener("click", () => {
  setExportMenuOpen(dom.exportMenuList.hidden, { focusFirst: true });
});

dom.exportMenuList.addEventListener("click", (event) => {
  const item = event.target.closest("[data-export]");
  if (!item) return;
  setExportMenuOpen(false);
  dom.exportMenuButton.focus();
  runExport(item.dataset.export);
});

// 메뉴 바깥을 누르면 닫습니다.
document.addEventListener("click", (event) => {
  if (!dom.exportMenu.contains(event.target)) setExportMenuOpen(false);
});

// 키보드: Esc 로 닫기, 위/아래/Home/End 로 이동
dom.exportMenu.addEventListener("keydown", (event) => {
  if (dom.exportMenuList.hidden) {
    if (event.key === "ArrowDown" && event.target === dom.exportMenuButton) {
      event.preventDefault();
      setExportMenuOpen(true, { focusFirst: true });
    }
    return;
  }
  const items = exportMenuItems();
  const index = items.indexOf(document.activeElement);
  switch (event.key) {
    case "Escape":
      event.preventDefault();
      setExportMenuOpen(false);
      dom.exportMenuButton.focus();
      break;
    case "ArrowDown":
      event.preventDefault();
      items[(index + 1) % items.length]?.focus();
      break;
    case "ArrowUp":
      event.preventDefault();
      items[(index - 1 + items.length) % items.length]?.focus();
      break;
    case "Home":
      event.preventDefault();
      items[0]?.focus();
      break;
    case "End":
      event.preventDefault();
      items[items.length - 1]?.focus();
      break;
    case "Tab":
      // 메뉴 밖으로 나가면 닫습니다.
      setExportMenuOpen(false);
      break;
    default:
  }
});

dom.refreshButton.addEventListener("click", () => refresh());
// 랜딩의 큰 검색창 → 메인 검색으로 넘깁니다. 입력값을 헤더 검색창에도 반영해
// 리포트 진입 후 상단 검색창이 비어 보이지 않게 합니다.
dom.landingForm?.addEventListener("submit", (event) => {
  event.preventDefault();
  const value = dom.landingInput?.value ?? "";
  dom.seedInput.value = value;
  dom.seedClear.hidden = value.length === 0;
  searchAndOpen(value);
});

// 둘러보기 — Seed ID 없이 바로 대표 샘플 서재로 들어갑니다.
dom.landingDemo?.addEventListener("click", () => loadDemo());

// 샘플 서고 미리보기 ↔ 실제 서고
dom.hallSampleToggle.addEventListener("click", () => {
  state.hall.sample = !state.hall.sample;
  renderHallView();
});
window.addEventListener("scroll", () => { dom.tip.hidden = true; }, { passive: true });

// 로고 클릭 시 첫 화면(검색·순위)으로 돌아갑니다.
document.addEventListener("click", (event) => {
  const brand = event.target.closest?.(".brand, .landing__brand");
  if (!brand) return;
  event.preventDefault();
  showLanding();
});

dom.demoToggle.addEventListener("click", () => {
  const nextChecked = dom.demoToggle.getAttribute("aria-checked") !== "true";
  if (nextChecked) {
    loadDemo();
    return;
  }
  if (devOn()) return exitDev(); // 개발자 모드에서 샘플을 끄면 개발자 모드도 끕니다
  dom.demoToggle.setAttribute("aria-checked", "false");
  state.demoMode = false;
  const seedId = normalizeSeedId(dom.seedInput.value);
  if (seedId) {
    loadSeed(seedId);
  } else {
    // 조회 중인 Seed 가 없으면 첫 화면(랜딩)으로 돌아갑니다.
    showLanding();
  }
});

// "n분 전 갱신" 표시를 주기적으로 최신화
setInterval(updateLastUpdatedLabel, 30_000);

/* ─────────────────────────── Boot ─────────────────────────── */

function boot() {
  buildNav();
  setActiveTab(DEFAULT_TAB_ID);
  renderHistory();

  const params = new URLSearchParams(window.location.search);
  const seedFromUrl = normalizeSeedId(params.get("seed") ?? params.get("seedId") ?? "");

  // 첫 화면은 여기서 한 번 고릅니다: 친구 링크(?seed=...)면 그 서재, 아니면 늘 첫 화면(검색·순위). 내 책은 [내 책 열기]로.
  if (firstScreen({ seedParam: seedFromUrl || null }) === "library") {
    dom.seedInput.value = seedFromUrl;
    dom.seedClear.hidden = false;
    loadSeed(seedFromUrl);
  } else {
    showLanding();
  }
}

boot();
