/**
 * coverInk.js — 웹 표지 칠하기
 *
 * 내 밑그림에서 칸을 골라(누르거나 끌기, 고른 칸에서 시작하면 빼기) "칠하기"로 굳힙니다. 앱 칠하기 화면과 같은 규칙
 * (coverRules: 창 안 밑그림 칸, 아직 안 칠한 칸, 칠할 수 있는 도트만큼). 굳힌 칸은 서버 편지함으로 보내고, 서버는
 * 저장된 표지에 바로 칠해 둡니다. 앱은 다음 동기화 때 같은 규칙으로 다시 굳히고 편지함을 비웁니다.
 * 밑그림 그리기·내 색 고르기는 앱에서만 합니다.
 */

import { postWebInk } from "./api.js";
import { COLUMNS, PAPER, SKETCH_OPACITY, canPick, colorOf, paintState, paintedInk, takePicks, windowOf } from "./coverRules.js";

const count = (n) => new Intl.NumberFormat("ko-KR").format(n);
const MAX_SIDE = 560; // 도화지 한 변 최대(px)

const FAIL = {
  0: "연결이 불안정해요. 잠시 뒤 다시 눌러 주세요",
  403: "연결이 끊겼어요. 내 서재를 다시 연결해 주세요",
  404: "서버가 아직 웹 칠하기를 받지 못해요(서버 업데이트가 필요해요)",
  409: "웹에서 칠한 기록이 많이 쌓였어요. 앱을 한 번 열어 동기화해 주세요",
};

export class CoverInkDialog {
  /** @param {HTMLDialogElement} dialog @param {{onPainted:(ink:string)=>void}} opts */
  constructor(dialog, { onPainted }) {
    const $ = (id) => dialog.querySelector(`#${id}`);
    Object.assign(this, {
      dialog, onPainted,
      canvas: $("ink-canvas"), countEl: $("ink-count"), status: $("ink-status"),
      autoBtn: $("ink-auto"), clearBtn: $("ink-clear"), commitBtn: $("ink-commit"), closeBtn: $("ink-close"),
    });
    this.picks = [];
    this.stroke = null; // { adding, start: 획 전 picks }
    this.busy = false;

    this.closeBtn.addEventListener("click", () => this.dialog.close());
    this.clearBtn.addEventListener("click", () => { this.picks = []; this.#say(""); this.#render(); });
    this.autoBtn.addEventListener("click", () => this.#autoPick());
    this.commitBtn.addEventListener("click", () => this.#commit());

    // 한 손가락·마우스: 누르거나 끌어서 고름. 고른 칸에서 시작한 획은 빼기.
    this.canvas.addEventListener("pointerdown", (e) => {
      const n = this.#cellAt(e);
      if (n == null || this.busy) return;
      this.canvas.setPointerCapture(e.pointerId);
      this.stroke = { adding: !this.picks.includes(n), start: [...this.picks], refused: false };
      this.#touch(n);
      e.preventDefault();
    });
    this.canvas.addEventListener("pointermove", (e) => {
      if (!this.stroke) return;
      const n = this.#cellAt(e);
      if (n != null) this.#touch(n);
    });
    const end = () => { this.stroke = null; };
    this.canvas.addEventListener("pointerup", end);
    this.canvas.addEventListener("pointercancel", () => { if (this.stroke) this.picks = this.stroke.start; end(); this.#render(); });
  }

  /** @param {{tree:Object, link:{seedId:string,webKey:string}|null, sample:boolean}} opts */
  open({ tree, link, sample }) {
    this.tree = tree;
    this.link = link;
    this.sample = Boolean(sample) || !link;
    this.state = paintState(tree);
    this.picks = [];
    this.#say(this.#emptyReason() ?? (this.sample ? "샘플 서재라 칠해 봐도 저장하지 않아요" : ""));
    this.#render();
    if (!this.dialog.open) this.dialog.showModal();
  }

  #emptyReason() {
    if (!this.state.info.cells) return "아직 밑그림이 없어요. 앱의 표지 꾸미기에서 밑그림을 먼저 골라 주세요";
    if (this.state.available === 0) return "칠할 수 있는 도트가 없어요. 집중하면 도트가 생겨요";
    return null;
  }

  #say(text) { this.status.textContent = text; }

  /** 화면 좌표 → 칸 번호(y*64+x). 창 밖이면 null. */
  #cellAt(e) {
    const { info } = this.state;
    if (!info.cells) return null;
    const rect = this.canvas.getBoundingClientRect();
    const { x0, y0 } = windowOf(info.stage);
    const x = Math.floor(((e.clientX - rect.left) / rect.width) * info.width);
    const y = Math.floor(((e.clientY - rect.top) / rect.height) * info.height);
    if (x < 0 || y < 0 || x >= info.width || y >= info.height) return null;
    return (y0 + y) * COLUMNS + (x0 + x);
  }

  #touch(n) {
    const at = this.picks.indexOf(n);
    if (!this.stroke.adding) {
      if (at >= 0) this.picks.splice(at, 1);
    } else if (at < 0 && canPick(this.state, n)) {
      if (this.picks.length >= this.state.available) {
        if (!this.stroke.refused) this.#say(`칠할 수 있는 도트 ${count(this.state.available)}칸을 다 골랐어요`);
        this.stroke.refused = true;
        return;
      }
      this.picks.push(n);
    } else return;
    if (!this.stroke.refused) this.#say("");
    this.#render();
  }

  /** 아래 줄부터, 같은 줄은 왼쪽부터 남은 도트만큼(앱 autoPick 과 같은 순서). */
  #autoPick() {
    const { info } = this.state;
    if (!info.cells) return;
    const { x0, x1, y0, y1 } = windowOf(info.stage);
    const chosen = new Set(this.picks);
    for (let y = y1 - 1; y >= y0 && this.picks.length < this.state.available; y--) {
      for (let x = x0; x < x1 && this.picks.length < this.state.available; x++) {
        const n = y * COLUMNS + x;
        if (!chosen.has(n) && canPick(this.state, n)) { this.picks.push(n); chosen.add(n); }
      }
    }
    this.#say("");
    this.#render();
  }

  async #commit() {
    const cells = takePicks(this.state, this.picks);
    if (!cells.length || this.busy) return;
    this.busy = true;
    this.#render();
    let ok = this.sample;
    if (!this.sample) {
      this.#say("칠하는 중…");
      const res = await postWebInk(this.link, { id: crypto.randomUUID(), cells });
      ok = res.ok; // 201 넣음, 200 이미 넣은 것(다시 보냄)
      if (!ok) this.#say(FAIL[res.status] ?? `칠하지 못했어요(${res.status}). 잠시 뒤 다시 눌러 주세요`);
    }
    this.busy = false;
    if (ok) {
      const ink = paintedInk(this.state, cells);
      this.tree = { ...this.tree, coverInk: ink };
      this.state = paintState(this.tree);
      this.picks = [];
      this.onPainted?.(ink);
      this.#say(this.sample
        ? `${count(cells.length)}칸을 칠해 봤어요(샘플이라 저장하지 않아요)`
        : `${count(cells.length)}칸을 칠했어요. 앱을 열면 앱 표지에도 들어가요`);
    }
    this.#render();
  }

  #render() {
    const { info, inked, available } = this.state;
    const picked = new Set(this.picks);
    this.countEl.textContent = info.cells
      ? `칠할 수 있는 도트 ${count(available)}칸 · 고른 칸 ${count(this.picks.length)} · 도화지 ${info.width}×${info.height}`
      : "밑그림 없음";
    this.commitBtn.textContent = this.picks.length ? `칠하기 (${count(this.picks.length)}칸)` : "칠하기";
    this.commitBtn.disabled = this.busy || !this.picks.length;
    this.clearBtn.disabled = this.busy || !this.picks.length;
    this.autoBtn.disabled = this.busy || !info.cells || this.picks.length >= available;
    this.canvas.setAttribute("aria-label", `표지 밑그림 ${info.width}×${info.height}, 칠한 칸 ${count(inked.size)}, 고른 칸 ${count(this.picks.length)}`);

    // 칸 크기: 정수 px, 화면에 맞춰. 레티나는 devicePixelRatio 로 또렷하게.
    const w = info.width, h = info.height;
    const side = Math.min(MAX_SIDE, Math.max(160, window.innerWidth - 64), Math.max(200, window.innerHeight - 300));
    const cs = Math.max(3, Math.floor(side / Math.max(w, h)));
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    this.canvas.style.width = `${w * cs}px`;
    this.canvas.style.height = `${h * cs}px`;
    this.canvas.width = Math.round(w * cs * dpr);
    this.canvas.height = Math.round(h * cs * dpr);
    const ctx = this.canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.globalAlpha = 1;
    ctx.fillStyle = PAPER;
    ctx.fillRect(0, 0, w * cs, h * cs);
    if (!info.cells) return;
    const { x0, x1, y0, y1 } = windowOf(info.stage);
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        const n = y * COLUMNS + x;
        const c = info.cells[n];
        if (c === 255) continue;
        const px = (x - x0) * cs, py = (y - y0) * cs;
        ctx.globalAlpha = inked.has(n) || picked.has(n) ? 1 : SKETCH_OPACITY;
        ctx.fillStyle = colorOf(info.cells, c);
        ctx.fillRect(px, py, cs, cs);
        if (picked.has(n)) { // 고른 칸: 아직 안 굳었다는 표시로 안쪽 테두리
          ctx.globalAlpha = 1;
          ctx.strokeStyle = "#1E1B18";
          ctx.lineWidth = Math.max(1, cs / 6);
          ctx.strokeRect(px + ctx.lineWidth / 2, py + ctx.lineWidth / 2, cs - ctx.lineWidth, cs - ctx.lineWidth);
        }
      }
    }
    ctx.globalAlpha = 1;
  }
}
