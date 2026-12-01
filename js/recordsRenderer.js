/**
 * recordsRenderer.js — 날짜별 기록 (하루 = 책의 한 면)
 *
 *  - 기록 탭: 최근 20주 히트맵 + 날짜 목록(더 보기)
 *  - 종합 탭: 최근 7일 목록
 *  날짜를 누르면 `onOpenDay(day, button)` 로 그 날이 든 권을 펼칩니다.
 */

import { RECORD_PAGE_SIZE } from "./config.js";
import { dayKey, pagesOf } from "./pixelLibrary.js";
import { durationText } from "./bookReader.js";

const dateText = new Intl.DateTimeFormat("ko-KR", { year: "numeric", month: "long", day: "numeric", weekday: "short" });
const HEATMAP_WEEKS = 20;

export class RecordsRenderer {
  constructor({ list, countLabel, moreButton, heatmap, previewList, onOpenDay }) {
    Object.assign(this, { list, countLabel, moreButton, heatmap, previewList, onOpenDay });
    this.pages = [];
    this.categories = [];
    this.visibleCount = RECORD_PAGE_SIZE;
    this.hasSessions = false;
    moreButton.addEventListener("click", () => {
      this.visibleCount += RECORD_PAGE_SIZE;
      this.render();
    });
  }

  setTree(tree) {
    const sessions = Array.isArray(tree?.sessions) ? tree.sessions : [];
    this.hasSessions = sessions.length > 0;
    this.categories = tree?.categories ?? [];
    this.pages = pagesOf(sessions).reverse(); // 최근 먼저
    this.visibleCount = RECORD_PAGE_SIZE;
    this.render();
  }

  clear() {
    this.setTree(null);
  }

  render() {
    this.countLabel.textContent = `${this.pages.length.toLocaleString("ko-KR")}일`;
    this.#fill(this.list, this.pages.slice(0, this.visibleCount));
    const remaining = this.pages.length - this.visibleCount;
    this.moreButton.hidden = remaining <= 0;
    this.moreButton.textContent = `${remaining.toLocaleString("ko-KR")}일 더 보기`;

    // 종합: 오늘부터 7일 안
    const since = dayKey(Date.now() / 1000 - 6 * 86400);
    this.#fill(this.previewList, this.pages.filter((p) => p.day >= since), "최근 7일 동안 기록이 없어요");
    this.#heatmap();
  }

  #fill(target, pages, emptyText = "표시할 기록이 없어요") {
    if (pages.length === 0) {
      const empty = document.createElement("li");
      empty.className = "day-list__empty";
      empty.textContent = this.hasSessions ? emptyText : "이 서재는 아직 날짜별 기록을 올리지 않았어요";
      target.replaceChildren(empty);
      return;
    }
    const max = Math.max(...pages.map((p) => p.seconds));
    target.replaceChildren(...pages.map((page) => this.#row(page, max)));
  }

  #row(page, max) {
    const item = document.createElement("li");
    const button = document.createElement("button");
    button.type = "button";
    button.className = "day-row";
    if (page.weeds >= 3) button.classList.add("is-crumpled");

    const date = document.createElement("span");
    date.className = "day-row__date";
    date.textContent = dateText.format(new Date(`${page.day}T12:00:00`));

    const swatches = document.createElement("span");
    swatches.className = "day-row__swatches";
    swatches.setAttribute("aria-hidden", "true");
    const seen = new Set();
    for (const s of page.sessions) {
      if (seen.has(s[4]) || seen.size >= 4) continue;
      seen.add(s[4]);
      const sw = document.createElement("span");
      sw.style.backgroundColor = this.categories[s[4]]?.colorHex ?? "#7A5230";
      swatches.append(sw);
    }

    const meta = document.createElement("span");
    meta.className = "day-row__meta";
    meta.textContent = `${page.sessions.length}회${page.weeds ? ` · 얼룩 ${page.weeds}` : ""}`;

    const total = document.createElement("span");
    total.className = "day-row__total";
    total.textContent = durationText(page.seconds);

    const bar = document.createElement("span");
    bar.className = "day-row__bar";
    bar.setAttribute("aria-hidden", "true");
    bar.style.setProperty("--w", `${Math.max(4, (page.seconds / (max || 1)) * 100)}%`);

    button.append(date, swatches, meta, total, bar);
    button.setAttribute("aria-label", `${date.textContent} ${total.textContent}, ${meta.textContent}. 책 펼치기`);
    button.addEventListener("click", () => this.onOpenDay(page.day, button));
    item.append(button);
    return item;
  }

  /** 최근 20주: 열 = 주(월요일 시작), 행 = 요일. 진할수록 오래 집중한 날. */
  #heatmap() {
    if (!this.heatmap) return;
    this.heatmap.hidden = !this.hasSessions;
    if (!this.hasSessions) return;
    const byDay = new Map(this.pages.map((p) => [p.day, p]));
    const today = new Date();
    today.setHours(12, 0, 0, 0);
    const mondayOffset = (today.getDay() + 6) % 7;
    const start = new Date(today);
    start.setDate(today.getDate() - mondayOffset - (HEATMAP_WEEKS - 1) * 7);

    const cells = [];
    for (let i = 0; i < HEATMAP_WEEKS * 7; i += 1) {
      const d = new Date(start);
      d.setDate(start.getDate() + i);
      const cell = document.createElement("span");
      cell.className = "heatmap__cell";
      if (d > today) cell.classList.add("is-future");
      const key = dayKey(d.getTime() / 1000);
      const page = byDay.get(key);
      const hours = (page?.seconds ?? 0) / 3600;
      cell.dataset.level = String(hours === 0 ? 0 : hours < 1 ? 1 : hours < 3 ? 2 : hours < 6 ? 3 : 4);
      cell.title = `${key} · ${page ? durationText(page.seconds) : "기록 없음"}`;
      cells.push(cell);
    }
    this.heatmap.replaceChildren(...cells);
    this.heatmap.setAttribute("role", "img");
    this.heatmap.setAttribute("aria-label", `최근 ${HEATMAP_WEEKS}주 집중 달력. 진할수록 오래 집중한 날`);
  }
}
