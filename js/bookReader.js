/**
 * bookReader.js — 책 펼치기
 *
 * 한 권의 기록을 하루 한 펼침으로 넘겨 봅니다. 넓은 화면은 왼쪽 면 시간 줄 + 오른쪽 면 글, 좁으면 한 면에 차례로.
 * 면마다 날짜·그날 합계, 줄마다 시각·분야·시간, 잉크 얼룩(3개 이상이면 구김). 세션 메모는 없습니다(서버에 없음).
 * 글: 연결된 내 서재의 "쓰는 중인 권" 오늘 면만 고칠 수 있고(5초 멈춤·닫기·탭 숨김에 저장), 지난 면은 덧붙이기만.
 * `<dialog>.showModal()` 이라 뒤 화면은 잠기고 Esc 로 닫힙니다. ←/→ 로 넘깁니다.
 */

import { pagesOf } from "./pixelLibrary.js";
import { addAddendum, fetchBook, saveBookPage, setBookVisibility } from "./api.js";
import { getMockBook } from "./mockData.js";
import { lineKind } from "./writingFormat.js";
import { clearLink, companionName, withParticle, isFrozen, mergeText, readLink, todayKey, withWriting } from "./bookWriting.js";

const WIDE = window.matchMedia("(min-width: 760px)");

const dateText = new Intl.DateTimeFormat("ko-KR", { month: "long", day: "numeric", weekday: "short" });
const rangeText = new Intl.DateTimeFormat("ko-KR", { year: "numeric", month: "long", day: "numeric" });
const VISIBILITY = { private: "나만", friends: "친구", public: "모두" };
const NEXT_VISIBILITY = { private: "friends", friends: "public", public: "private" };
const SAVE_DELAY_MS = 5000;

const timeText = new Intl.DateTimeFormat("ko-KR", { hour: "2-digit", minute: "2-digit", hour12: false });

/** 1시간 20분 / 45분 */
export function durationText(seconds) {
  if (seconds > 0 && seconds < 60) return "1분 미만";
  const minutes = Math.floor(Math.max(0, seconds) / 60); // 앱 Goal.durationText · 순위표 formatDuration 처럼 내림
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h && m) return `${h}시간 ${m}분`;
  return h ? `${h}시간` : `${m}분`;
}

export class BookReader {
  constructor({ dialog, title, range, spread, prev, next, pos, close, lock, status }) {
    Object.assign(this, { dialog, title, range, spread, prev, next, pos, close, lock, status });
    this.base = [];
    this.pages = [];
    this.index = 0;
    this.categories = [];
    this.companions = [];
    this.ctx = null;
    this.book = null;
    this.link = null;
    /** 오늘 면 편집 상태 `{ day, body, rev, dirty, timer }` (연결·로드 끝난 뒤에만) */
    this.edit = null;
    this.queue = Promise.resolve();

    prev.addEventListener("click", () => this.turn(-1));
    next.addEventListener("click", () => this.turn(1));
    close.addEventListener("click", () => dialog.close());
    lock.addEventListener("click", () => this.#cycleVisibility());
    dialog.addEventListener("keydown", (event) => {
      // 글 입력 중의 ←/→ 는 커서 이동
      if (event.target instanceof HTMLTextAreaElement || event.target instanceof HTMLInputElement) return;
      if (event.key === "ArrowLeft") { event.preventDefault(); this.turn(-1); }
      if (event.key === "ArrowRight") { event.preventDefault(); this.turn(1); }
    });
    // 바깥(어두운 배경)을 누르면 닫기
    dialog.addEventListener("click", (event) => {
      if (event.target === dialog) dialog.close();
    });
    dialog.addEventListener("close", () => this.#flush());
    document.addEventListener("visibilitychange", () => document.hidden && this.#flush());
    WIDE.addEventListener("change", () => this.dialog.open && this.render());
  }

  /**
   * @param {Object} tree 서재 (`categories`)
   * @param {{index:number, sessions:Array|null, progress:number}} volume
   * @param {string|null} [day] 처음 펼칠 날 `YYYY-MM-DD`
   * @param {HTMLElement} [opener] 닫은 뒤 포커스를 돌려줄 요소
   * @param {{seedId:string, demo:boolean, writing:boolean}} [ctx] 서재 주인·샘플 여부·쓰는 중인 권인지
   */
  open(tree, volume, day = null, opener = null, ctx = { seedId: "", demo: true, writing: false }) {
    this.#flush();
    this.categories = tree?.categories ?? [];
    this.companions = tree?.companions ?? [];
    this.volume = volume;
    this.ctx = ctx;
    this.book = null;
    this.edit = null;
    this.status.textContent = "";
    const link = readLink();
    this.link = link; // 연결 안 했으면 null → 헤더 없이 요청
    this.owner = Boolean(link && !ctx.demo && link.seedId === ctx.seedId);

    this.base = volume.sessions ? pagesOf(volume.sessions) : [];
    // 내 서재의 쓰는 중인 권은 세션이 없어도 오늘 면이 있습니다(남의 서재·샘플은 쓸 수 없으니 빈 면을 넣지 않음).
    const today = todayKey();
    if (this.owner && ctx.writing && !this.base.some((p) => p.day === today)) {
      this.base.push({ day: today, sessions: [], seconds: 0, weeds: 0 });
    }
    this.pages = withWriting(this.base, null);
    // 세션이 없는 권: 옛 형식 서재이거나, 한 세션이 여러 권을 한꺼번에 채운 경우
    this.emptyText = volume.sessions
      ? "이 권에는 따로 적힌 날이 없어요. 앞 권의 긴 집중이 이 권까지 채웠어요."
      : "이 서재는 아직 날짜별 기록을 올리지 않았어요.";
    const found = day ? this.pages.findIndex((p) => p.day === day) : -1;
    this.index = found >= 0 ? found : this.owner && ctx.writing ? this.pages.length - 1 : 0;

    this.title.textContent = `${volume.index}권`;
    const first = this.pages[0]?.sessions[0]?.[0];
    const last = this.pages.findLast((p) => p.sessions.length)?.sessions.at(-1)?.[1];
    this.range.textContent = first
      ? `${rangeText.format(first * 1000)} ~ ${rangeText.format(last * 1000)}${volume.progress < 1 ? " · 쓰는 중" : ""}`
      : "";

    this.render();
    if (opener) this.dialog.addEventListener("close", () => opener.focus(), { once: true });
    if (!this.dialog.open) this.dialog.showModal();
    // 첫 포커스는 넘기기 버튼에 (닫기에 두면 Enter 한 번에 닫혀 버림). 좁은 화면에서 맨 아래 버튼으로
    // 스크롤되면 제목·닫기가 화면 밖으로 밀리므로 스크롤하지 않고 맨 위에서 엽니다.
    (this.next.disabled ? this.close : this.next).focus({ preventScroll: true });
    this.dialog.scrollTop = 0;
    this.#loadBook(volume.index);
  }

  /** 책의 글을 받아 면에 끼웁니다. 샘플은 네트워크 없이 목 데이터. */
  async #loadBook(n) {
    const opened = this.volume;
    await this.queue; // 방금 닫으며 올린 저장이 끝난 뒤 받아야 옛 글·rev 를 안 받습니다.
    if (this.volume !== opened) return;
    if (this.ctx.demo) {
      this.#setBook(getMockBook(this.base.map((p) => p.day)));
      return;
    }
    const res = await fetchBook(this.ctx.seedId, n, this.link);
    if (this.volume !== opened || !this.dialog.open) return; // 그새 다른 책을 열었거나 닫음
    if (!res.ok) {
      this.status.textContent = "글을 불러오지 못했어요.";
      return;
    }
    this.#setBook(res.data);
  }

  #setBook(book) {
    this.book = book;
    const current = this.pages[this.index]?.day;
    this.pages = withWriting(this.base, book);
    const at = this.pages.findIndex((p) => p.day === current);
    if (at >= 0) this.index = at;
    const today = this.pages.find((p) => p.day === todayKey());
    if (this.owner && this.ctx.writing && today && !book.hidden) {
      this.edit = this.#newEdit(today);
    }
    this.render();
  }

  #newEdit(page) {
    return { day: page.day, body: page.writing.body, rev: page.writing.rev, dirty: false, stopped: false, timer: 0,
      seedId: this.ctx.seedId, n: this.volume.index, link: this.link };
  }

  /** 자정이 지나면 오늘 면을 끼우고 어제 면은 굳은 면으로 다시 그립니다. 쓰던 글은 저장될 때까지 남깁니다. */
  #checkDay() {
    const today = todayKey();
    if (!this.ctx.writing || !this.book || this.pages.some((p) => p.day === today)) return;
    this.base.push({ day: today, sessions: [], seconds: 0, weeds: 0 });
    const current = this.pages[this.index]?.day;
    this.pages = withWriting(this.base, this.book);
    this.index = Math.max(0, this.pages.findIndex((p) => p.day === current));
    this.#rollEdit();
    const focused = document.activeElement === this.area;
    this.render();
    if (focused && this.area) this.area.focus();
  }

  /** 앞 날 글이 다 저장됐으면 편집을 오늘 면으로 옮깁니다. */
  #rollEdit() {
    const today = this.pages.find((p) => p.day === todayKey());
    if (this.owner && today && (!this.edit || (!this.edit.dirty && this.edit.day !== today.day))) this.edit = this.#newEdit(today);
  }

  turn(delta) {
    const target = this.index + delta;
    if (target < 0 || target >= this.pages.length) return;
    this.#flush();
    this.index = target;
    this.render();
  }

  render() {
    const spread = [];
    const data = this.pages[this.index];
    if (!data) {
      spread.push(this.#emptyPage());
    } else if (WIDE.matches) {
      spread.push(this.#timePage(data), this.#writingPage(data));
    } else {
      const page = this.#timePage(data);
      page.append(this.#writing(data));
      spread.push(page);
    }
    this.spread.replaceChildren(...spread);
    this.spread.classList.toggle("is-single", spread.length === 1);

    // 자물쇠는 내 서재의 책일 때만
    this.lock.hidden = !(this.owner && this.book);
    if (!this.lock.hidden) {
      const label = VISIBILITY[this.book.visibility] ?? "나만";
      this.lock.textContent = `공개: ${label}`;
      this.lock.setAttribute("aria-label", `공개 범위: ${label}`);
    }

    const total = this.pages.length;
    const active = document.activeElement;
    this.prev.disabled = this.index <= 0;
    this.next.disabled = this.index + 1 >= total;
    // 끝 면에서 누르던 버튼이 꺼지면 포커스가 대화상자 밖으로 빠지므로 옆 버튼으로 옮깁니다.
    if (active instanceof HTMLButtonElement && active.disabled) {
      (!this.prev.disabled ? this.prev : !this.next.disabled ? this.next : this.close).focus();
    }
    this.pos.textContent = total ? `${this.index + 1} / ${total}면` : "";
  }

  #emptyPage() {
    const page = document.createElement("article");
    page.className = "reader-page reader-page--empty";
    page.textContent = this.emptyText;
    return page;
  }

  /** 시간 줄 면 (왼쪽) */
  #timePage(data) {
    const page = document.createElement("article");
    page.className = "reader-page";
    if (data.weeds >= 3) page.classList.add("is-crumpled");

    const head = document.createElement("header");
    head.className = "reader-page__head";
    const date = document.createElement("h3");
    date.textContent = dateText.format(new Date(`${data.day}T12:00:00`));
    const sum = document.createElement("span");
    sum.textContent = data.sessions.length ? durationText(data.seconds) : "";
    head.append(date, sum);

    const list = document.createElement("ol");
    list.className = "reader-page__lines";
    for (const s of data.sessions) {
      const category = this.categories[s[4]];
      const line = document.createElement("li");
      const time = document.createElement("span");
      time.className = "reader-page__time";
      time.textContent = timeText.format(s[0] * 1000);
      const swatch = document.createElement("span");
      swatch.className = "reader-page__swatch";
      swatch.style.backgroundColor = category?.colorHex ?? "#7A5230";
      swatch.setAttribute("aria-hidden", "true");
      const name = document.createElement("span");
      name.className = "reader-page__name";
      name.textContent = category?.name ?? "미분류";
      const length = document.createElement("span");
      length.className = "reader-page__len";
      length.textContent = durationText(s[2]);
      line.append(time, swatch, name, length);
      const mate = companionName({ companions: this.companions }, s);
      if (mate) {
        const together = document.createElement("span");
        together.className = "reader-page__together";
        together.textContent = `· ${withParticle(mate)} 함께`;
        line.append(together);
      }
      list.append(line);
    }

    page.append(head, list);

    if (data.weeds > 0) {
      const blots = document.createElement("div");
      blots.className = "reader-page__blots";
      blots.setAttribute("role", "img");
      blots.setAttribute("aria-label", `잉크 얼룩 ${data.weeds}개`);
      for (let i = 0; i < Math.min(data.weeds, 6); i += 1) {
        const blot = document.createElement("span");
        blot.className = "ink-blot";
        blot.style.setProperty("--i", String(i));
        blots.append(blot);
      }
      page.append(blots);
    }
    return page;
  }

  /** 글 면 (넓은 화면의 오른쪽) */
  #writingPage(data) {
    const page = document.createElement("article");
    page.className = "reader-page reader-page--writing";
    page.append(this.#writing(data));
    return page;
  }

  /** 글 영역: 가려짐 / 오늘 면 편집 / 읽기 + 덧붙임 */
  #writing(data) {
    const box = document.createElement("section");
    box.className = "reader-writing";
    box.setAttribute("aria-label", "글");
    const w = data.writing;

    if (w.hidden || this.book?.hidden) {
      const cover = document.createElement("p");
      cover.className = "reader-cover";
      cover.textContent = `이 권의 글은 ${this.book?.visibility === "friends" ? "친구만" : "주인만"} 볼 수 있어요`;
      box.append(cover);
      return box;
    }

    // 자정이 지난 어제 면은 저장 전 글이 있는 동안만 입력칸으로 둡니다.
    const editing = this.edit?.day === data.day && (data.day === todayKey() || this.edit.dirty);
    if (editing) {
      const label = document.createElement("label");
      label.className = "reader-writing__label";
      label.htmlFor = "reader-area";
      label.textContent = "오늘 면에 쓰기";
      const area = document.createElement("textarea");
      area.id = "reader-area";
      area.className = "reader-writing__area";
      area.maxLength = 4000;
      area.value = this.edit.body;
      area.addEventListener("input", () => {
        const edit = this.edit;
        edit.body = area.value;
        edit.dirty = true;
        data.writing.body = area.value; // 면을 넘겼다 와도 쓰던 글 유지
        clearTimeout(edit.timer);
        edit.timer = setTimeout(() => this.#flush(edit), SAVE_DELAY_MS);
        this.status.textContent = "";
        this.#checkDay();
      });
      this.area = area;
      box.append(label, area);
    } else if (this.owner && this.ctx.writing && !this.book && data.day === todayKey()) {
      box.append(this.#dim("불러오는 중…"));
    } else if (w.body) {
      const body = document.createElement("p");
      body.className = "reader-writing__body";
      body.append(...formatBody(w.body));
      box.append(body);
    } else if (!w.addenda.length) {
      box.append(this.#dim("쓴 글이 없어요."));
    }

    if (w.addenda.length) {
      const list = document.createElement("ul");
      list.className = "reader-writing__addenda";
      for (const a of w.addenda) {
        const item = document.createElement("li");
        const when = document.createElement("span");
        when.textContent = `덧붙임 · ${dateText.format(new Date(`${a.day}T12:00:00`))}`;
        item.append(when, document.createTextNode(a.text));
        list.append(item);
      }
      box.append(list);
    }

    // 굳은 면은 덧붙이기만
    if (this.owner && this.book && isFrozen(data.day, todayKey())) box.append(this.#addendumForm(data));
    return box;
  }

  #dim(text) {
    const p = document.createElement("p");
    p.className = "reader-writing__dim";
    p.textContent = text;
    return p;
  }

  #addendumForm(data) {
    const form = document.createElement("form");
    form.className = "reader-writing__add";
    const open = document.createElement("button");
    open.type = "button";
    open.className = "btn btn--outline btn--label";
    open.textContent = "+ 덧붙이기";
    const area = document.createElement("textarea");
    area.className = "reader-writing__area reader-writing__area--small";
    area.maxLength = 500;
    area.setAttribute("aria-label", "덧붙일 글");
    area.hidden = true;
    const send = document.createElement("button");
    send.type = "submit";
    send.className = "btn btn--green btn--label";
    send.textContent = "붙이기";
    send.hidden = true;
    open.addEventListener("click", () => {
      open.hidden = true; area.hidden = false; send.hidden = false; area.focus();
    });
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const text = area.value.trim();
      if (!text) return;
      send.disabled = true;
      const res = await addAddendum(this.ctx.seedId, this.volume.index, data.day, text, todayKey(), this.link);
      send.disabled = false;
      if (res.ok) {
        Object.assign(data.writing, this.#writingOf(res.data.page));
        this.status.textContent = "덧붙였어요.";
        this.render();
      } else if (res.status === 403) {
        this.#lost();
      } else {
        this.status.textContent = res.status === 409 ? "이 면에는 더 덧붙일 수 없어요." : "덧붙이지 못했어요. 다시 시도해 주세요.";
      }
    });
    form.append(open, area, send);
    return form;
  }

  #writingOf(page) {
    return { body: page.body ?? "", rev: page.rev ?? 0, addenda: page.addenda ?? [], hidden: false };
  }

  /** 쓰던 글이 있으면 저장합니다. 닫기·면 넘기기·탭 숨김·5초 멈춤에서 불립니다. */
  #flush(edit = this.edit) {
    if (!edit) return;
    clearTimeout(edit.timer);
    if (!edit.dirty || edit.stopped) return;
    // 저장은 한 줄로: 앞 저장이 끝난 rev 로 다음 저장이 나가야 스스로 409 를 만들지 않습니다.
    this.queue = this.queue.then(() => this.#save(edit, edit.seedId, edit.n, edit.link));
  }

  async #save(edit, seedId, n, link, retry = true) {
    if (!edit.dirty) return;
    const sent = edit.body;
    edit.dirty = false;
    this.#say(edit, "저장하는 중…");
    const res = await saveBookPage(seedId, n, edit.day, sent, edit.rev, link);
    const page = this.pages.find((p) => p.day === edit.day);
    if (res.ok) {
      edit.rev = res.data.page.rev;
      if (page) page.writing.rev = edit.rev;
      // 저장 중에 더 쓴 글이 있으면 그대로 dirty (input 이 다시 true 로 세움)
      this.#say(edit, "저장했어요.");
      if (!edit.dirty && this.edit === edit) { this.#checkDay(); this.#rollEdit(); if (this.edit !== edit) this.render(); }
    } else if (res.status === 409 && res.data?.page) {
      // 다른 기기에서 먼저 고침: 서버 글 뒤에 내 글을 붙여 둘 다 남깁니다.
      edit.rev = res.data.page.rev;
      edit.body = mergeText(res.data.page.body ?? "", edit.body);
      if (page) { page.writing.body = edit.body; page.writing.rev = edit.rev; }
      if (this.area && this.edit === edit) this.area.value = edit.body;
      edit.dirty = true;
      this.#say(edit, "다른 곳에서 쓴 글과 합쳤어요.");
      if (retry) await this.#save(edit, seedId, n, link, false);
    } else {
      if (res.status === 403) { edit.dirty = true; edit.stopped = true; this.#lost(); return; } // 열쇠가 무효: 글은 화면에 두고 재시도 중단
      if (res.status === 400) { edit.dirty = true; edit.stopped = true; this.#say(edit, "이 면은 더 고칠 수 없어요."); return; } // 글은 화면에 두고 재시도 중단
      edit.dirty = true; // 다음 입력·닫기·복귀 때 다시 올립니다. 네트워크 실패면 조금 뒤에도 한 번 더.
      if (res.status === 0) edit.timer = setTimeout(() => this.#flush(edit), SAVE_DELAY_MS * 2);
      this.#say(edit, res.status === 413 ? "글이 너무 길어요." : "저장하지 못했어요. 다시 시도할게요.");
    }
  }

  /** 서버가 열쇠를 거절(403): 연결을 지우고 다시 연결하도록 안내. */
  #lost() {
    clearLink();
    this.status.textContent = "연결이 끊겼어요. 다시 연결해 주세요";
  }

  /** 지금 보고 있는 편집일 때만 안내문을 바꿉니다. */
  #say(edit, text) {
    if (this.edit === edit) this.status.textContent = text;
  }

  async #cycleVisibility() {
    const visibility = NEXT_VISIBILITY[this.book?.visibility] ?? "friends";
    const res = await setBookVisibility(this.ctx.seedId, this.volume.index, visibility, this.link);
    if (res.ok) {
      this.book.visibility = res.data.visibility;
      this.status.textContent = `공개 범위: ${VISIBILITY[res.data.visibility]}`;
      this.render();
    } else if (res.status === 403) {
      this.#lost();
    } else {
      this.status.textContent = "공개 범위를 바꾸지 못했어요.";
    }
  }
}

const READ_MARKS = { bullet: ["•", ""], todo: ["☐", "할 일"], done: ["☑", "완료"] };

/** 면 본문을 줄 종류대로 그리기(읽기만). 글자는 textContent 로만 넣어 HTML 이 되지 않습니다. */
function formatBody(text) {
  const nodes = [];
  text.split("\n").forEach((line, i) => {
    if (i) nodes.push("\n");
    const { kind, rest } = lineKind(line);
    if (kind === "text") return nodes.push(line);
    const span = document.createElement(kind === "h1" || kind === "h2" ? "strong" : "span");
    span.className = `read-${kind}`;
    const mark = READ_MARKS[kind];
    if (mark) {
      const glyph = document.createElement("span");
      glyph.setAttribute("aria-hidden", "true");
      glyph.textContent = `${mark[0]} `;
      span.append(glyph);
      if (mark[1]) {
        const said = document.createElement("span");
        said.className = "sr-only";
        said.textContent = `${mark[1]}: `;
        span.append(said);
      }
    }
    span.append(rest);
    nodes.push(span);
  });
  return nodes;
}
