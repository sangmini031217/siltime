/**
 * statsRenderer.js — 10,000시간 숙련도 · 성장 단계 · 카테고리 분포 렌더링
 * 숫자 포맷터도 이 모듈에서 단일 소스로 관리합니다.
 */

import {
  MASTERY_TARGET_SECONDS,
  MILESTONE_STAGES,
  SECONDS_PER_HOUR,
} from "./config.js";
import { dayKey, volumesOf } from "./pixelLibrary.js";

/* ──────────────────────────── Formatters ──────────────────────────── */

const numberFormat = new Intl.NumberFormat("ko-KR");
const decimalFormat = new Intl.NumberFormat("ko-KR", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const dateFormat = new Intl.DateTimeFormat("ko-KR", {
  year: "numeric",
  month: "short",
  day: "numeric",
});
const relativeFormat = new Intl.RelativeTimeFormat("ko-KR", { numeric: "auto" });

/** 안전한 숫자 변환 */
export function toFiniteNumber(value, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

/** 초 → "1,224시간 20분" / "38분" / "12초" */
export function formatDuration(seconds) {
  const total = Math.max(0, Math.round(toFiniteNumber(seconds)));
  if (total === 0) return "0분";

  const hours = Math.floor(total / SECONDS_PER_HOUR);
  const minutes = Math.floor((total % SECONDS_PER_HOUR) / 60);

  if (hours > 0) {
    return minutes > 0
      ? `${numberFormat.format(hours)}시간 ${minutes}분`
      : `${numberFormat.format(hours)}시간`;
  }
  if (minutes > 0) return `${minutes}분`;
  return `${total}초`;
}

/** 초 → "1,224시간" (시 단위 반올림 내림) */
export function formatHours(seconds) {
  const hours = Math.floor(Math.max(0, toFiniteNumber(seconds)) / SECONDS_PER_HOUR);
  return `${numberFormat.format(hours)}시간`;
}

/** 초 → 시(실수) */
export function toHours(seconds) {
  return Math.max(0, toFiniteNumber(seconds)) / SECONDS_PER_HOUR;
}

/** 0.00 형식 퍼센트 문자열 */
export function formatPercent(percent) {
  return `${decimalFormat.format(Math.max(0, toFiniteNumber(percent)))}%`;
}

/** ISO 문자열 → "2025. 10. 21." */
export function formatDate(isoString) {
  if (!isoString) return "—";
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return "—";
  return dateFormat.format(date);
}

/** ISO 문자열 → "3분 전" / "2일 전" (OP.GG 갱신 표시용) */
export function formatRelativeTime(isoString, now = Date.now()) {
  if (!isoString) return "—";
  const timestamp = Date.parse(isoString);
  if (Number.isNaN(timestamp)) return "—";

  const diffSeconds = Math.round((timestamp - now) / 1000);
  const absolute = Math.abs(diffSeconds);

  if (absolute < 10) return "방금";
  if (absolute < 60) return relativeFormat.format(Math.round(diffSeconds), "second");
  if (absolute < 3600) return relativeFormat.format(Math.round(diffSeconds / 60), "minute");
  if (absolute < 86400) return relativeFormat.format(Math.round(diffSeconds / 3600), "hour");
  if (absolute < 2_592_000) return relativeFormat.format(Math.round(diffSeconds / 86400), "day");
  if (absolute < 31_536_000)
    return relativeFormat.format(Math.round(diffSeconds / 2_592_000), "month");
  return relativeFormat.format(Math.round(diffSeconds / 31_536_000), "year");
}

/** 숫자에 천 단위 구분 */
export function formatCount(value, unit = "") {
  const n = Math.max(0, Math.round(toFiniteNumber(value)));
  return unit ? `${numberFormat.format(n)}${unit}` : numberFormat.format(n);
}

/* ──────────────────────────── Domain helpers ──────────────────────────── */

/** globalFocusSeconds → 10,000시간 대비 진행률(%) */
export function calculateMasteryPercent(globalFocusSeconds) {
  const seconds = Math.max(0, toFiniteNumber(globalFocusSeconds));
  return (seconds / MASTERY_TARGET_SECONDS) * 100;
}

/**
 * 누적 시간(hours)에 해당하는 성장 단계를 찾습니다.
 * stageId 가 주어지면 그 단계를 우선합니다.
 * @returns {{stage: object, index: number, total: number}}
 */
export function resolveMilestone(hours, stageId = null) {
  const total = MILESTONE_STAGES.length;

  if (stageId) {
    const forcedIndex = MILESTONE_STAGES.findIndex((s) => s.id === stageId);
    if (forcedIndex >= 0) {
      return { stage: MILESTONE_STAGES[forcedIndex], index: forcedIndex, total };
    }
  }

  let index = 0;
  for (let i = 0; i < total; i += 1) {
    if (hours >= MILESTONE_STAGES[i].minHours) index = i;
  }
  return { stage: MILESTONE_STAGES[index], index, total };
}

/** 아직 도달하지 않은 다음 단계 (마지막 단계면 null) */
export function findNextStage(hours) {
  return MILESTONE_STAGES.find((stage) => hours < stage.minHours) ?? null;
}

/* ──────────────────────────── Aggregation ──────────────────────────── */

/**
 * 트리 한 건을 요약 통계로 집계합니다.
 * 요약 스탯 · 카테고리 테이블 · 기록 리스트가 모두 이 결과를 공유합니다.
 */
export function aggregateTree(tree) {
  const sessions = Array.isArray(tree?.sessions) ? tree.sessions : [];
  const declared = Array.isArray(tree?.categories) ? tree.categories : [];
  const volumes = volumesOf(tree);

  const lengths = sessions.map((s) => Math.max(0, toFiniteNumber(s[2])));
  const sessionFocusTotal = lengths.reduce((sum, value) => sum + value, 0);
  const maxFocusSeconds = lengths.length > 0 ? Math.max(...lengths) : 0;
  const avgFocusSeconds = lengths.length > 0 ? sessionFocusTotal / lengths.length : 0;
  const weedCount = sessions.reduce((sum, s) => sum + Math.max(0, toFiniteNumber(s[5])), 0);
  const recordDays = new Set(sessions.map((s) => dayKey(s[1]))).size;

  // 분야별 세션 수 (세션의 분야 위치 → categories 배열)
  const sessionStats = new Map();
  for (const s of sessions) {
    const entry = sessionStats.get(s[4]) ?? { count: 0, seconds: 0 };
    entry.count += 1;
    entry.seconds += Math.max(0, toFiniteNumber(s[2]));
    sessionStats.set(s[4], entry);
  }

  const categoryTotal = declared.reduce(
    (sum, category) => sum + Math.max(0, toFiniteNumber(category.focusSeconds)),
    0,
  );

  const categories = declared
    .map((category, index) => {
      const stats = sessionStats.get(index) ?? { count: 0, seconds: 0 };
      const focusSeconds = Math.max(0, toFiniteNumber(category.focusSeconds));
      return {
        id: String(category.id),
        name: String(category.name ?? "미분류"),
        colorHex: normalizeHex(category.colorHex),
        /** 분야 누적 집중 시간 (앱이 집계한 값) */
        focusSeconds,
        sessionCount: stats.count,
        /** 세션 한 번의 평균 길이 */
        avgSessionSeconds: stats.count > 0 ? stats.seconds / stats.count : 0,
        share: categoryTotal > 0 ? (focusSeconds / categoryTotal) * 100 : 0,
      };
    })
    .sort((a, b) => b.focusSeconds - a.focusSeconds);

  const current = volumes[volumes.length - 1];
  return {
    sessions,
    volumes,
    volumeCount: volumes.length,
    currentVolume: current ?? null,
    weedCount,
    recordDays,
    maxFocusSeconds,
    avgFocusSeconds,
    categoryTotal,
    categories,
    sessionCount: Math.max(sessions.length, toFiniteNumber(tree?.sessionCount)),
    activeDays: Math.max(recordDays, toFiniteNumber(tree?.activeDays)),
    longestStreakDays: Math.max(0, toFiniteNumber(tree?.longestStreakDays)),
  };
}

/* ──────────────────────────── Renderer ──────────────────────────── */

export class StatsRenderer {
  /**
   * @param {Object} elements 렌더 대상 DOM 요소 묶음
   */
  constructor(elements) {
    this.el = elements;
  }

  /** 트리 전체를 반영 */
  render(tree) {
    const summary = aggregateTree(tree);
    this.renderMastery(tree.globalFocusSeconds);
    this.renderBreakdown(tree.categories);
    this.renderSummary(tree, summary);
    this.renderCategoryTable(summary);
  }

  /** 비어 있는 상태 */
  clear() {
    const empty = aggregateTree({ sessions: [], categories: [] });
    this.renderMastery(0);
    this.renderBreakdown([]);
    this.renderSummary({ globalFocusSeconds: 0 }, empty);
    this.renderCategoryTable(empty);
  }

  /* ── 요약 스탯 그리드 (OP.GG 전적 요약) ──────────────────────────────── */
  renderSummary(tree, summary = aggregateTree(tree)) {
    if (!this.el.summaryGrid) return;

    const cells = [
      { label: "꽂힌 책", value: formatCount(summary.volumeCount, "권") },
      { label: "누적 세션", value: formatCount(summary.sessionCount, "회") },
      { label: "평균 집중", value: summary.sessions.length ? formatDuration(summary.avgFocusSeconds) : "—" },
      { label: "최고 집중", value: summary.sessions.length ? formatDuration(summary.maxFocusSeconds) : "—" },
      { label: "기록한 날", value: formatCount(summary.activeDays, "일") },
      { label: "최장 연속", value: formatCount(summary.longestStreakDays, "일") },
      { label: "잉크 얼룩", value: summary.sessions.length ? formatCount(summary.weedCount, "개") : "—" },
      { label: "지금 권", value: summary.currentVolume ? `${summary.currentVolume.index}권 ${Math.floor(summary.currentVolume.progress * 100)}%` : "—" },
    ];

    const fragment = document.createDocumentFragment();
    cells.forEach((cell) => {
      const item = document.createElement("div");
      item.className = "summary-grid__item";

      const dt = document.createElement("dt");
      dt.className = "summary-grid__label";
      dt.textContent = cell.label;

      const dd = document.createElement("dd");
      dd.className = "summary-grid__value";
      dd.textContent = cell.value;

      item.append(dt, dd);
      fragment.append(item);
    });

    this.el.summaryGrid.replaceChildren(fragment);
  }

  /* ── 카테고리 테이블 (OP.GG 챔피언 전적) ─────────────────────────────── */
  renderCategoryTable(summary) {
    if (!this.el.categoryTableBody) return;

    this.el.categoryTableBody.replaceChildren();

    if (summary.categories.length === 0) {
      const row = document.createElement("tr");
      const cell = document.createElement("td");
      cell.colSpan = 5;
      cell.className = "data-table__empty";
      cell.textContent = "표시할 카테고리가 없어요";
      row.append(cell);
      this.el.categoryTableBody.append(row);
      return;
    }

    const fragment = document.createDocumentFragment();
    /** @type {Array<[HTMLElement, number]>} */
    const pendingWidths = [];

    summary.categories.forEach((category, index) => {
      const row = document.createElement("tr");
      row.dataset.categoryId = category.id;

      // 카테고리 (순위 + 색 점 + 이름)
      const nameCell = document.createElement("td");
      nameCell.className = "data-table__name";
      const rank = document.createElement("span");
      rank.className = "data-table__rank";
      rank.textContent = String(index + 1);
      const dot = document.createElement("span");
      dot.className = "data-table__dot";
      dot.style.backgroundColor = category.colorHex;
      const name = document.createElement("span");
      name.textContent = category.name;
      nameCell.append(rank, dot, name);

      const countCell = document.createElement("td");
      countCell.className = "data-table__num";
      countCell.textContent = category.sessionCount > 0 ? formatCount(category.sessionCount, "회") : "—";

      const totalCell = document.createElement("td");
      totalCell.className = "data-table__num";
      totalCell.textContent = formatHours(category.focusSeconds);

      const avgCell = document.createElement("td");
      avgCell.className = "data-table__num";
      avgCell.textContent =
        category.sessionCount > 0 ? formatDuration(category.avgSessionSeconds) : "—";

      // 비중 (막대 + %)
      const shareCell = document.createElement("td");
      shareCell.className = "data-table__share";
      const gauge = document.createElement("span");
      gauge.className = "gauge";
      const gaugeFill = document.createElement("span");
      gaugeFill.className = "gauge__fill";
      gaugeFill.style.backgroundColor = category.colorHex;
      gauge.append(gaugeFill);
      const shareText = document.createElement("span");
      shareText.className = "data-table__share-value";
      shareText.textContent = formatPercent(category.share);
      shareCell.append(gauge, shareText);
      pendingWidths.push([gaugeFill, category.share]);

      row.append(nameCell, countCell, totalCell, avgCell, shareCell);
      fragment.append(row);
    });

    this.el.categoryTableBody.append(fragment);
    applyWidths(this.el.categoryTableBody, pendingWidths);
  }

  /* ── 10,000시간 ─────────────────────────────────────────────────────── */
  renderMastery(globalFocusSeconds) {
    const seconds = Math.max(0, toFiniteNumber(globalFocusSeconds));
    const percent = calculateMasteryPercent(seconds);
    const clamped = Math.min(100, percent);
    const remaining = Math.max(0, MASTERY_TARGET_SECONDS - seconds);

    this.el.masteryPercent.textContent = formatPercent(percent);
    this.el.masteryFill.style.width = `${clamped}%`;
    this.el.masteryHours.textContent = formatHours(seconds);
    this.el.masteryRemaining.textContent = formatHours(remaining);
    this.el.masteryProgress.setAttribute("aria-valuenow", clamped.toFixed(2));
    this.el.masteryProgress.setAttribute(
      "aria-valuetext",
      `${formatHours(seconds)} / 10,000시간 (${formatPercent(percent)})`,
    );
  }

  /* ── 카테고리 분포 ──────────────────────────────────────────────────── */
  renderBreakdown(categories) {
    const list = Array.isArray(categories) ? categories.slice() : [];
    const normalized = list
      .map((c) => ({
        id: String(c?.id ?? ""),
        name: String(c?.name ?? "미분류"),
        colorHex: normalizeHex(c?.colorHex),
        focusSeconds: Math.max(0, toFiniteNumber(c?.focusSeconds)),
      }))
      .filter((c) => c.focusSeconds > 0)
      .sort((a, b) => b.focusSeconds - a.focusSeconds);

    const total = normalized.reduce((sum, c) => sum + c.focusSeconds, 0);

    this.el.breakdownTotal.textContent = formatHours(total);
    this.el.stackBar.replaceChildren();
    this.el.chipList.replaceChildren();

    if (total === 0) {
      const empty = document.createElement("li");
      empty.className = "chip chip--empty";
      empty.textContent = "기록한 카테고리가 없어요";
      this.el.chipList.append(empty);
      return;
    }

    const barFragment = document.createDocumentFragment();
    const chipFragment = document.createDocumentFragment();
    /** @type {Array<[HTMLElement, number]>} 삽입 후 한 번에 적용할 목표 폭 */
    const pendingWidths = [];

    normalized.forEach((category) => {
      const share = (category.focusSeconds / total) * 100;

      const segment = document.createElement("div");
      segment.className = "stack-bar__segment";
      segment.dataset.categoryId = category.id;
      segment.style.backgroundColor = category.colorHex;
      segment.title = `${category.name} ${formatPercent(share)}`;
      barFragment.append(segment);
      pendingWidths.push([segment, share]);

      const chip = document.createElement("li");
      chip.className = "chip";
      chip.dataset.categoryId = category.id;
      chip.style.setProperty("--chip-color", category.colorHex);
      chip.innerHTML =
        '<span class="chip__dot" aria-hidden="true"></span>' +
        `<span class="chip__name"></span><span class="chip__value"></span>`;
      chip.querySelector(".chip__name").textContent = category.name;
      chip.querySelector(".chip__value").textContent =
        `${formatHours(category.focusSeconds)} · ${formatPercent(share)}`;
      chipFragment.append(chip);
    });

    this.el.stackBar.append(barFragment);
    this.el.chipList.append(chipFragment);
    applyWidths(this.el.stackBar, pendingWidths);
  }

}

/**
 * 삽입이 끝난 요소들에 목표 폭을 적용합니다.
 *
 * 한 번 강제 리플로우를 발생시켜 브라우저가 "폭 0" 상태를 확정하게 만든 뒤
 * 최종 폭을 대입하므로, requestAnimationFrame 없이도 CSS 트랜지션이 재생됩니다.
 * (rAF 에 의존하면 백그라운드 탭·headless 환경에서 폭이 0 으로 남습니다.)
 *
 * @param {HTMLElement} container 리플로우 기준 컨테이너
 * @param {Array<[HTMLElement, number]>} entries [요소, 퍼센트] 쌍
 */
export function applyWidths(container, entries) {
  if (entries.length === 0) return;
  void container.offsetWidth; // 강제 리플로우 (트랜지션 시작점 확정)
  entries.forEach(([element, percent]) => {
    element.style.width = `${Math.max(0, Math.min(100, toFiniteNumber(percent)))}%`;
  });
}

/** #RGB / #RRGGBB 검증 후 정규화 */
export function normalizeHex(value, fallback = "#8D8880") {
  if (typeof value !== "string") return fallback;
  const hex = value.trim();
  if (/^#[0-9a-fA-F]{3}$/.test(hex)) {
    return `#${hex[1]}${hex[1]}${hex[2]}${hex[2]}${hex[3]}${hex[3]}`.toUpperCase();
  }
  if (/^#[0-9a-fA-F]{6}$/.test(hex)) return hex.toUpperCase();
  return fallback;
}
