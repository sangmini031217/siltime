// 첫 화면 서고: 위는 모두의 표지(누적 순위로 1위 표지 칸에 한 사람씩), 아래는 이번 주 베스트 평대.
import { COLUMNS, windowOf } from "./coverRules.js";
import { drawCover, coverElement } from "./coverView.js";
import { assignSlots, currentWeekKeyKST, muralSlots, totalRank, weekRank, weekSecondsOf } from "./hallRules.js";
import { durationText } from "./bookReader.js";

const MURAL_CANDIDATES = 5;
const MURAL_MIN_SKETCH = 50;
const MURAL_MAX_WIDTH = 480;
const TABLE_COUNT = 15;

const nameOf = (user) => user.nickname || user.seedId;
const el = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
};

// 시간과 분 사이는 줄을 바꾸지 않습니다(좁은 평대에서 "4시간 / 8분"으로 갈라지지 않게).
export const weekTimeText = (seconds) => `이번 주 ${durationText(Number(seconds) || 0).replace(" ", "\u00a0")}`;

/**
 * @param {HTMLElement} host
 * @param {Array<Object>} users 서고 피드 사용자
 * @param {{store, onOpen:(user)=>void, onHover?:(user|null, target|null)=>void, now?:Date}} options
 */
export function renderCoverHall(host, users, { store, onOpen, onHover = () => {}, now = new Date() }) {
  store.disconnect(); // 지난 그리기의 책들을 놓는다
  const token = (host.__hallToken = (host.__hallToken ?? 0) + 1);
  if (!users.length) return host.replaceChildren();
  const mural = el("section", "hall-mural");
  mural.hidden = true;
  host.replaceChildren(mural, tableSection(users, { store, onOpen, now }));
  fillMural(mural, totalRank(users), { store, onOpen, onHover, isStale: () => host.__hallToken !== token });
}

/* ── 모두의 표지 ─────────────────────────────────────────────────────── */

async function fillMural(section, ranked, { store, onOpen, onHover, isStale }) {
  const candidates = ranked.slice(0, MURAL_CANDIDATES);
  const infos = await Promise.all(candidates.map((user) => store.get(user.seedId)));
  if (isStale()) return;
  const pick = infos.findIndex((info) => info?.cells && info.sketchCount >= MURAL_MIN_SKETCH);
  if (pick < 0) return;
  const info = infos[pick];
  const owner = candidates[pick];

  const slots = muralSlots(info.cells, info.stage);
  const seats = assignSlots(slots.length, ranked.length);
  const userAt = new Map(seats.map((slot, rank) => [slots[slot], ranked[rank]]));

  const canvas = el("canvas", "hall-mural__canvas");
  canvas.width = Math.min(MURAL_MAX_WIDTH, (section.parentElement?.clientWidth || MURAL_MAX_WIDTH) - 24); // 24: 책 테두리 여백
  canvas.setAttribute("role", "img");
  canvas.setAttribute("aria-label", `모두의 표지: ${nameOf(owner)}의 표지, ${seats.length}명이 칸을 채우고 있어요`);
  drawCover(canvas, info, { owned: new Set(userAt.keys()) });
  // 칸이 정수 px 가 되도록 CSS 크기도 캔버스와 같게
  canvas.style.width = `${canvas.width}px`;

  const cell = canvas.width / info.width;
  const { x0, y0 } = windowOf(info.stage);
  const hit = (event) => {
    const rect = canvas.getBoundingClientRect();
    const scale = rect.width / canvas.width;
    const cx = Math.floor((event.clientX - rect.left) / scale / cell);
    const cy = Math.floor((event.clientY - rect.top) / scale / cell);
    if (cx < 0 || cy < 0 || cx >= info.width || cy >= info.height) return null;
    const user = userAt.get((cy + y0) * COLUMNS + cx + x0);
    if (!user) return null;
    const size = cell * scale;
    const box = { left: rect.left + cx * size, top: rect.top + cy * size, width: size, height: size };
    return { user, target: { getBoundingClientRect: () => box } };
  };
  canvas.addEventListener("pointermove", (event) => {
    const found = hit(event);
    canvas.style.cursor = found ? "pointer" : "default";
    onHover(found?.user ?? null, found?.target ?? null);
  });
  canvas.addEventListener("pointerleave", () => onHover(null, null));
  canvas.addEventListener("click", (event) => {
    const found = hit(event);
    if (found) onOpen(found.user);
  });

  const art = el("div", "cover-book cover-book--large hall-mural__book");
  art.append(canvas);
  section.replaceChildren(
    el("h2", "hall__title", "모두의 표지"),
    el("p", "hall__sub", `누적 ${pick + 1}위 ${nameOf(owner)}의 표지예요. 도트 하나가 한 사람이고, 위쪽일수록 오래 집중했어요.`),
    art,
  );
  section.hidden = false;
}

/* ── 이번 주 베스트 평대 ─────────────────────────────────────────────── */

function tableSection(users, { store, onOpen, now }) {
  const section = el("section", "hall-best");
  const ranked = weekRank(users, now);
  const key = currentWeekKeyKST(now);
  const book = (user, rank, size) => bookButton(user, rank, size, { store, onOpen, seconds: weekSecondsOf(user, key) });

  section.append(el("h2", "hall__title", "이번 주 베스트"));
  if (ranked.length && ranked.every((user) => weekSecondsOf(user, key) === 0)) {
    section.append(el("p", "hall__sub", "이번 주 기록이 아직 없어요"));
  }
  if (!ranked.length) return section;

  const table = el("div", "hall-table");
  const top = el("div", "hall-table__top");
  top.append(...ranked.slice(0, 3).map((user, i) => book(user, i + 1, "large")));
  const rest = el("div", "hall-table__rest");
  rest.append(...ranked.slice(3, TABLE_COUNT).map((user, i) => book(user, i + 4, "small")));
  table.append(top);
  if (rest.childElementCount) table.append(rest);
  section.append(table);

  const more = ranked.slice(TABLE_COUNT);
  if (more.length) {
    const grid = el("div", "hall-more");
    grid.id = "hall-more";
    grid.hidden = true;
    const toggle = el("button", "text-button hall-best__more", "전체 보기");
    toggle.type = "button";
    toggle.setAttribute("aria-expanded", "false");
    toggle.setAttribute("aria-controls", grid.id);
    toggle.addEventListener("click", () => {
      grid.replaceChildren(...more.map((user, i) => book(user, i + TABLE_COUNT + 1, "small")));
      grid.hidden = false;
      toggle.setAttribute("aria-expanded", "true");
      toggle.hidden = true;
      grid.querySelector("button")?.focus();
    });
    section.append(toggle, grid);
  }
  return section;
}

function bookButton(user, rank, size, { store, onOpen, seconds }) {
  const button = el("button", `hall-book hall-book--${size}${rank <= 3 ? ` hall-book--rank${rank}` : ""}`);
  button.type = "button";
  button.setAttribute("aria-label", `${rank}위, ${nameOf(user)}, ${weekTimeText(seconds)}${user.isSample ? " (샘플)" : ""}. 서재 열기`);
  button.addEventListener("click", () => onOpen(user));

  const cover = el("span", "hall-book__cover");
  cover.setAttribute("aria-hidden", "true");
  const art = coverElement({ size, label: `${nameOf(user)}의 표지` });
  cover.append(art);
  if (rank <= 3) cover.append(el("span", "hall-book__badge", String(rank)));
  if (rank === 1) cover.append(el("span", "hall-book__band", "베스트 1위"));
  store.observe(art, user.seedId, (info) => drawCover(art.querySelector("canvas"), info));

  const caption = el("span", "hall-book__caption");
  caption.setAttribute("aria-hidden", "true");
  caption.append(el("span", "hall-book__name", nameOf(user)), el("span", "hall-book__time", weekTimeText(seconds)));
  button.append(cover, caption);
  return button;
}
