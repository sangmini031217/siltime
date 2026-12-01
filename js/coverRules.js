// 표지 순수 규칙. 앱 SilTime/CoverRules.swift 와 같은 값을 냅니다(DOM 없음).
export const COLUMNS = 64;
export const ROWS = 80;
/**
 * 집중으로 받는 칸: k번째 칸(1부터)은 300 + step·(k−1)초, 5,120칸 = 정확히 10,000시간(앱 CoverRules.focusDots 와 같은 값).
 * T(k) = 300k + step·k(k−1)/2, step = 2(G − 300D)/(D(D−1)). 앱처럼 경계를 정수 ⌈T(k)⌉ 로 판정해 1초까지 맞춥니다.
 */
export const FIRST_DOT_SECONDS = 300;
export const GOAL_SECONDS = 36_000_000;
const TOTAL_DOTS = COLUMNS * ROWS;
const DEN = TOTAL_DOTS * (TOTAL_DOTS - 1); // 26,209,280
const HALF_STEP_NUM = GOAL_SECONDS - TOTAL_DOTS * FIRST_DOT_SECONDS; // step/2 = 34,464,000/DEN
export const SKETCH_OPACITY = 0.25;
export const PAPER = "#F5EFE4";
export const PALETTE = ["#B85A4A", "#E8B84B", "#7E9F68", "#4D725B", "#4E768A", "#E07A3E",
  "#BA4A36", "#9E6F3A", "#C87F54", "#E5C199", "#A6AB7C", "#7A7253"];
export const STAGE_SIZES = [[16, 20], [24, 30], [40, 50], [64, 80]];

/** 색 번호: 0–b 는 기본 12색, c–z·A–Z 는 사용자가 고른 "내 색"(최대 50). 앱 CoverCells 와 같은 형식. */
const ALPHABET = "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ";
const MAX_CUSTOM = ALPHABET.length - PALETTE.length;

/** 5,120자(+ 내 색 RRGGBB 이어 붙임) → 칸 배열(255 = 빈 칸), `.colors` 에 내 색("#RRGGBB"). 형식이 틀리면 null. */
export function parseCover(str) {
  const total = COLUMNS * ROWS;
  if (typeof str !== "string" || str.length < total) return null;
  const tail = str.slice(total);
  if (!/^(?:[0-9A-F]{6})*$/.test(tail) || tail.length / 6 > MAX_CUSTOM) return null;
  const out = new Uint8Array(total);
  for (let i = 0; i < total; i++) {
    const ch = str[i];
    const p = ch === "." ? 255 : ALPHABET.indexOf(ch);
    if (p < 0) return null;
    out[i] = p;
  }
  out.colors = tail.match(/.{6}/g)?.map((h) => `#${h}`) ?? [];
  return out;
}

/** 색 번호 → 칠할 색. 내 색 목록에 없는 번호는 기본 색으로(깨진 값에도 그림이 남게). */
export function colorOf(cells, p) {
  return p < PALETTE.length ? PALETTE[p] : cells?.colors?.[p - PALETTE.length] ?? PALETTE[p % PALETTE.length];
}

/** 칠한 칸 5,120자(. 또는 1) → 0/1 배열. 형식이 틀리면 null(옛 앱처럼 그린다). */
export function parseInk(str) {
  if (typeof str !== "string" || !/^[.1]{5120}$/.test(str)) return null;
  return Uint8Array.from(str, (ch) => (ch === "1" ? 1 : 0));
}

const clampStage = (s) => Math.min(Math.max(Math.trunc(Number(s)) || 1, 1), 4);

/** 아래 가운데 창. 끝은 배타. */
export function windowOf(stage) {
  const [w, h] = STAGE_SIZES[clampStage(stage) - 1];
  const x0 = Math.floor((COLUMNS - w) / 2);
  return { x0, x1: x0 + w, y0: ROWS - h, y1: ROWS };
}

/** 창 안 밑그림 칸 번호(y*64+x), 아래 줄부터·같은 줄은 왼쪽부터. */
export function fillOrder(cells, stage) {
  const { x0, x1, y0, y1 } = windowOf(stage);
  const out = [];
  for (let y = y1 - 1; y >= y0; y--) for (let x = x0; x < x1; x++) if (cells[y * COLUMNS + x] !== 255) out.push(y * COLUMNS + x);
  return out;
}

export function growthSeconds(tree) {
  const rows = Array.isArray(tree?.sessions) ? tree.sessions : [];
  return rows.reduce((sum, r) => {
    const v = Number(Array.isArray(r) ? r[3] : 0);
    return sum + (Number.isFinite(v) && v > 0 ? v : 0);
  }, 0);
}

/** k칸을 받는 가장 작은 정수 누적 초 = ⌈T(k)⌉ (k 는 0…5,120). 분자는 2^53 아래라 정확합니다. */
export function dotBoundary(k) {
  const n = Math.min(Math.max(Math.trunc(k), 0), TOTAL_DOTS);
  return Math.ceil((FIRST_DOT_SECONDS * n * DEN + HALF_STEP_NUM * n * (n - 1)) / DEN);
}

/** 누적 초(얼룩 반영) → 집중으로 받은 칸 0…5,120. 근으로 어림한 뒤 정수 경계로 ±1 보정. */
export function earnedDots(seconds) {
  const s = Math.min(Math.max(Math.floor(Number(seconds) || 0), 0), GOAL_SECONDS);
  const step = (2 * HALF_STEP_NUM) / DEN;
  const linear = FIRST_DOT_SECONDS - step / 2;
  let k = Math.floor((-linear + Math.sqrt(linear * linear + 2 * step * s)) / step);
  k = Math.min(Math.max(k, 0), TOTAL_DOTS);
  while (k < TOTAL_DOTS && dotBoundary(k + 1) <= s) k += 1;
  while (k > 0 && dotBoundary(k) > s) k -= 1;
  return k;
}

/** 칸 합계 = 집중으로 받은 칸 + 보상 칸(퀘스트·연속·만화). */
export function dotsOf(tree) {
  const bonus = Number(tree?.bonusDots);
  return earnedDots(growthSeconds(tree)) + (Number.isFinite(bonus) && bonus > 0 ? Math.floor(bonus) : 0);
}

/** ink 가 있으면 표시한 칸 ∩ 밑그림 ∩ 창, 없으면 번 도트만큼 fillOrder 앞쪽. */
export function filledSet(cells, stage, dots, ink = null) {
  const order = fillOrder(cells, stage);
  return new Set(ink ? order.filter((i) => ink[i]) : order.slice(0, Math.max(0, dots)));
}

export function coverInfo(tree) {
  const cells = parseCover(tree?.cover);
  const stage = clampStage(tree?.coverStage);
  const { x0, x1, y0, y1 } = windowOf(stage);
  const dots = dotsOf(tree);
  const sketchCount = cells ? fillOrder(cells, stage).length : 0;
  const ink = parseInk(tree?.coverInk);
  const filled = cells ? filledSet(cells, stage, dots, ink) : new Set();
  return {
    cells, stage, width: x1 - x0, height: y1 - y0, dots,
    filled,
    sketchCount, leftover: Math.max(0, dots - (ink ? filled.size : sketchCount)),
  };
}

/** 손으로 칠한 듯한 순서: 드문 색부터(개수↑, 팔레트 번호↑, 칸 번호↑). 앞 n칸에 표시한 coverInk(5,120자)를 만듭니다. */
export function inkFor(cover, n) {
  const cells = parseCover(cover);
  const count = new Array(ALPHABET.length).fill(0);
  const sketch = [];
  cells.forEach((p, i) => { if (p !== 255) { count[p] += 1; sketch.push(i); } });
  sketch.sort((a, b) => count[cells[a]] - count[cells[b]] || cells[a] - cells[b] || a - b);
  const ink = new Array(cells.length).fill(".");
  for (const i of sketch.slice(0, Math.max(0, n))) ink[i] = "1";
  return ink.join("");
}

const countText = (n) => new Intl.NumberFormat("ko-KR").format(n);

/** 서재 표지 아래 한 줄. 표지가 없으면(아직 고르지 않음) 칠할 수 있는 도트 수를 알려 줍니다. */
export function coverCaption(info) {
  const filled = countText(info.filled.size);
  const leftover = info.leftover ? `칠할 수 있는 도트 ${countText(info.leftover)}칸` : "";
  return info.cells
    ? `도화지 ${info.width}×${info.height} · 칠한 칸 ${filled}` + (leftover ? ` · ${leftover}` : "")
    : "아직 표지를 고르지 않았어요" + (leftover ? ` · ${leftover}이 기다려요` : "");
}

/* ── 웹 표지 칠하기: 앱 CoverRules.canInk · commit 과 같은 규칙. 앱이 동기화 때 같은 규칙으로 다시 굳힙니다. ── */

/** 칠하기 화면 상태: coverInfo + 칠한 칸(Set) + 칠할 수 있는 도트. */
export function paintState(tree) {
  const info = coverInfo(tree);
  const inked = new Set(info.filled);
  const base = parseInk(tree?.coverInk) ? tree.coverInk : null; // 창 밖 칠한 칸도 그대로 두려고 원본을 기억
  return { info, inked, base, available: info.cells ? Math.max(0, info.dots - inked.size) : 0 };
}

/** 창 안 밑그림 칸이고 아직 안 칠했을 때만 true. */
export function canPick(state, n) {
  const { cells, stage } = state.info;
  if (!cells || !Number.isInteger(n) || n < 0 || n >= COLUMNS * ROWS) return false;
  const { x0, x1, y0, y1 } = windowOf(stage);
  const x = n % COLUMNS, y = Math.floor(n / COLUMNS);
  return x >= x0 && x < x1 && y >= y0 && y < y1 && cells[n] !== 255 && !state.inked.has(n);
}

/** 고른 순서대로, 겹침·안 되는 칸을 빼고 칠할 수 있는 도트만큼. */
export function takePicks(state, picks) {
  const out = [];
  const seen = new Set();
  for (const n of picks) {
    if (out.length >= state.available) break;
    if (seen.has(n) || !canPick(state, n)) continue;
    seen.add(n);
    out.push(n);
  }
  return out;
}

/** 칠한 칸 + 새로 칠한 칸 → coverInk 5,120자. 칠한 칸 기록이 없던 표지도 보이던 칸에서 시작합니다(앱 migrated 와 같음). */
export function paintedInk(state, cells) {
  const out = state.base ? [...state.base] : new Array(COLUMNS * ROWS).fill(".");
  for (const n of state.inked) out[n] = "1";
  for (const n of cells) out[n] = "1";
  return out.join("");
}
