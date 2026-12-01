// 표지 그리기(앱 CoverView 와 같게): 창 안 칸만, 칠한 칸은 팔레트 색, 밑그림은 연하게, 크림색 종이.
import { COLUMNS, PAPER, SKETCH_OPACITY, colorOf, windowOf } from "./coverRules.js";

/**
 * info 가 없거나 cells 가 없으면 빈 종이. owned(Set) 를 주면 칠한 칸 대신 그 칸을 진하게.
 * 칸 크기는 캔버스 너비에서 정수로 정하고, 캔버스 크기를 칸에 딱 맞춥니다.
 */
export function drawCover(canvas, info, { owned = null } = {}) {
  const w = info?.width ?? 16;
  const h = info?.height ?? 20;
  canvas.dataset.base ||= String(canvas.width); // 다시 그려도 처음 너비 기준(줄어들지 않게)
  const cs = Math.max(1, Math.floor(Number(canvas.dataset.base) / w));
  canvas.width = w * cs;
  canvas.height = h * cs;
  const ctx = canvas.getContext("2d");
  ctx.imageSmoothingEnabled = false;
  ctx.globalAlpha = 1;
  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  if (!info?.cells) return;
  const on = owned ?? info.filled;
  const { x0, x1, y0, y1 } = windowOf(info.stage);
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const i = y * COLUMNS + x;
      const c = info.cells[i];
      if (c === 255) continue;
      ctx.globalAlpha = on.has(i) ? 1 : SKETCH_OPACITY;
      ctx.fillStyle = colorOf(info.cells, c);
      ctx.fillRect((x - x0) * cs, (y - y0) * cs, cs, cs);
    }
  }
  ctx.globalAlpha = 1;
}

/** 칸 크기 정수배가 되도록 고른 캔버스 너비(px). 64칸 창도 또렷하게. */
const CANVAS_WIDTH = { large: 320, medium: 160, small: 80 };

/** 크림색 책(왼쪽 책등 그림자) 안에 표지 캔버스 하나. */
export function coverElement({ info = null, size = "medium", label = "표지" } = {}) {
  const book = document.createElement("div");
  book.className = `cover-book cover-book--${size}`;
  const canvas = document.createElement("canvas");
  canvas.className = "cover-book__canvas";
  canvas.width = CANVAS_WIDTH[size] ?? CANVAS_WIDTH.medium;
  canvas.setAttribute("role", "img");
  canvas.setAttribute("aria-label", label);
  drawCover(canvas, info);
  book.append(canvas);
  return book;
}
