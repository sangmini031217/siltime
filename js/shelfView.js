/**
 * shelfView.js — 도트 책장을 화면에 꽂습니다 (갤러리 미니 책장 · 보고서).
 *
 * 캔버스는 도트 단위(112 × 240)로 그리고 CSS 로 키웁니다(`image-rendering: pixelated`).
 * 책 버튼은 같은 비율(%)로 캔버스 위에 겹쳐 두어, 창 크기가 바뀌어도 다시 그릴 필요가 없습니다.
 */

import { SHELF_H, SHELF_W, TOTAL_VOLUMES, bookColor, bookSlots, drawBook, shelfCanvas } from "./pixelLibrary.js";

/**
 * 책장 한 칸(60권까지)을 만듭니다.
 *
 * @param {Array<{hex:?string, progress:number, height?:number, label:string}>} books 꽂을 순서대로
 * @param {Object} [options]
 * @param {boolean} [options.leanLast] 마지막 책을 기대어 세움 (지금 쓰는 권)
 * @param {(index:number, button:HTMLButtonElement) => void} [options.onOpen] 없으면 책을 누를 수 없음
 * @param {(index:number, el:HTMLElement|null) => void} [options.onHover] 말풍선용
 * @returns {HTMLDivElement}
 */
export function shelfUnit(books, { leanLast = false, onOpen = null, onHover = null } = {}) {
  const unit = document.createElement("div");
  unit.className = "shelf-unit";

  const canvas = document.createElement("canvas");
  canvas.width = SHELF_W;
  canvas.height = SHELF_H;
  canvas.className = "shelf-unit__canvas";
  canvas.setAttribute("aria-hidden", "true");
  const ctx = canvas.getContext("2d");
  ctx.drawImage(shelfCanvas(SHELF_W), 0, 0);

  const slots = bookSlots(Math.min(books.length, TOTAL_VOLUMES), leanLast);
  slots.forEach((base, index) => {
    const book = books[index];
    const slot = book.height ? { ...base, height: book.height } : base;
    const ox = slot.x - slot.leanOffset;
    const oy = slot.baseY - slot.height;
    drawBook(ctx, slot, bookColor(book.hex), book.progress ?? 1, ox, oy);

    if (!onOpen) return;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "shelf-unit__book";
    button.setAttribute("aria-label", book.label);
    // 책이 좁아 위 선반까지 누를 수 있게 4도트 늘립니다.
    const top = oy - 4;
    const width = slot.width + slot.leanOffset + 1;
    Object.assign(button.style, {
      left: `${(ox / SHELF_W) * 100}%`,
      top: `${(top / SHELF_H) * 100}%`,
      width: `${(width / SHELF_W) * 100}%`,
      height: `${((slot.height + 4) / SHELF_H) * 100}%`,
    });
    button.addEventListener("click", () => onOpen(index, button));
    if (onHover) {
      button.addEventListener("pointerenter", () => onHover(index, button));
      button.addEventListener("focus", () => onHover(index, button));
      button.addEventListener("pointerleave", () => onHover(index, null));
      button.addEventListener("blur", () => onHover(index, null));
    }
    unit.append(button);
  });

  unit.prepend(canvas);
  return unit;
}
