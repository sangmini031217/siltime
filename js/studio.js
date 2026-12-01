/**
 * studio.js — 웹 쓰기 화면
 *
 * 위 막대(상태 점·시계·오늘 합계·일시정지/끝내기/기록하지 않고 닫기) + 왼쪽 장·면 목록 + 가운데 서식 편집기.
 * 타이머는 첫 글자에서 시작하고 2분 쉬면 멈추며 마지막 입력 시각까지만 셉니다(typingTimer.js).
 * 끝낸 기록은 Worker 편지함으로 보내고, 못 보낸 기록은 브라우저 outbox 에 남겨 다시 보냅니다.
 * 글 저장은 bookReader.js 와 같은 흐름(한 줄 저장 큐, 409 면 mergeText 후 다시 저장)입니다.
 * 샘플은 글·기록을 보내지 않고, 체험(연결 안 함)은 글을 이 브라우저(TRIAL_KEY)에만 둡니다.
 */

import { addAddendum, fetchBook, fetchFocusStatuses, fetchWebSessions, postWebSession, saveBookPage } from "./api.js";
import { clearLink, isFrozen, mergeText, restoreUnsaved, todayKey, unsavedKey } from "./bookWriting.js";
import { durationText } from "./bookReader.js";
import { attachTrial } from "./entry.js";
import { render as renderInk } from "./editorOverlay.js";
import { pagesOf } from "./pixelLibrary.js";
import { endNow, idleStep, isValidTypingTimer, onInput, reconcileTimer } from "./typingTimer.js";
import { continueOnEnter, toggleTodo } from "./writingFormat.js";
import {
  CHAPTER_KEY, OUTBOX_KEY, TIMER_KEY, UNCATEGORIZED, chapterOptions, elapsedSeconds, finishMessage,
  isAppFocusing, isLongTimer, loadJSON, mergeInbox, outboxAfterSend, pause, removeKey, saveJSON, todaySeconds,
} from "./webTimer.js";

/** 체험 글(문자열, saveJSON 으로 저장). 연결하면 오늘 면에 붙일 수 있게 Task 4 가 읽습니다. */
export const TRIAL_KEY = "siltime:trial-draft";
const SAVE_DELAY_MS = 1500;
const RETRY_MS = SAVE_DELAY_MS * 4; // 저장 실패(연결 끊김·이상한 응답) 뒤 다시 보내기까지
export const MAX_CHARS = 4000;
const APP_CHECK_MS = 60_000; // 앱 집중 상태는 1분마다(탭이 다시 보일 때도) 다시 봅니다. 숨은 탭은 틱이 밀려 횟수 대신 시각으로
const SENDING = "보내는 중…";
const IDLE_MSG = "2분 동안 입력이 없어 멈췄어요 · 쉰 시간은 세지 않아요";
const weekText = new Intl.DateTimeFormat("ko-KR", { weekday: "short" });
const monthDayText = new Intl.DateTimeFormat("ko-KR", { month: "long", day: "numeric" });
const shortDay = (day) => `${Number(day.slice(5, 7))}/${Number(day.slice(8))}`;

const clockText = (s) => [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60].map((n) => String(n).padStart(2, "0")).join(":");
const lineIndexAt = (text, at) => text.slice(0, at).split("\n").length - 1;

export class Studio {
  constructor(root) {
    this.root = root;
    // 타이머 칩(점·시계·오늘 합계)은 위 막대(.site-header)에 있어 root 밖에서도 찾습니다.
    const $ = (name) => root.querySelector(`[data-studio="${name}"]`) ?? document.querySelector(`[data-studio="${name}"]`);
    Object.assign(this, {
      dot: $("dot"), clock: $("clock"), todayTotal: $("today"),
      pauseBtn: $("pause"), finishBtn: $("finish"), discardBtn: $("discard"), longNote: $("long"), busyNote: $("busy"),
      outboxRow: $("outbox"), outboxCount: $("outbox-count"), resend: $("resend"),
      msg: $("msg"), meta: $("meta"), save: $("save"),
      drawerBtn: $("drawer-btn"), chapterList: $("chapters"), pageList: $("pages"),
      editor: $("editor"), mirror: $("mirror"), area: $("area"), past: $("past"),
      title: $("title"), props: $("props"), todayBtn: $("today-btn"), find: $("find"),
    });
    this.visibility = null; // 고른 장의 공개 범위(서버가 준 값, 모르면 null)
    this.timer = null;
    this.inbox = [];
    this.localDone = []; // 샘플·체험에서 끝낸 기록: 보내지 않고 이 탭의 오늘 합계에만 더합니다
    this.sampleBodies = new Map(); // 샘플 글은 저장하지 않지만 장을 오가도 이 탭에서는 남깁니다
    this.edit = null; // 고른 장의 오늘 면 편집(지난 면을 보는 동안에도 저장 큐를 위해 남김)
    this.queue = Promise.resolve();
    this.tick = 0;
    this.lastAppCheck = 0;
    this.sendQ = Promise.resolve(); // 보내기도 한 줄로: 보내는 중에 끝낸 기록은 앞 보내기가 끝난 뒤 다시 보냅니다
    this.memOutbox = []; // 저장소가 막힌 브라우저에서도 끝낸 기록을 이 탭에서는 보낼 수 있게
    this.loaded = Promise.resolve(); // 고른 장의 글을 다 받을 때까지
    this.inboxGen = 0; // 편지함 받기 차례: 늦게 온 옛 응답은 버립니다

    // 마지막 입력 뒤 시간은 세지 않게 마지막 입력 시각에서 멈춥니다.
    // 다른 탭이 더 쓴 타이머를 옛 마지막 입력으로 덮지 않게 먼저 맞춥니다.
    this.pauseBtn.addEventListener("click", () => {
      this.#sync();
      if (this.timer) this.#setTimer(pause(this.timer, this.timer.lastInputAt)); else this.#render();
      this.#refocus();
    });
    this.finishBtn.addEventListener("click", () => { const done = this.#end(); this.#refocus(); return done; });
    this.discardBtn.addEventListener("click", () => {
      this.#setTimer(null);
      this.msg.textContent = "기록하지 않고 닫았어요";
      this.#refocus();
    });
    // 쓰기 화면은 페이지 본문이라 Esc 로 닫지 않고 서랍만 닫습니다. 한글 조합 취소용 Esc 는 건드리지 않습니다.
    document.addEventListener("keydown", (e) => {
      if (e.key !== "Escape" || e.isComposing || this.root.hidden) return;
      if (this.root.classList.contains("is-drawer")) this.#drawer(false, true);
    });
    this.resend.addEventListener("click", () => { this.msg.textContent = ""; this.#sendOutbox(); });
    this.drawerBtn.addEventListener("click", () => this.#drawer(!this.root.classList.contains("is-drawer")));
    this.chapterList.addEventListener("click", (e) => {
      const id = e.target.closest("[data-id]")?.dataset.id;
      if (id != null) this.#pickChapter(id);
    });
    this.pageList.addEventListener("click", (e) => {
      const day = e.target.closest("[data-day]")?.dataset.day;
      if (day) this.#showDay(day, true);
    });
    this.todayBtn?.addEventListener("click", () => this.#showDay(this.dayNow, true));
    this.find?.addEventListener("input", () => this.#renderChapters()); // 목차 찾기: 장 이름에 든 글자로 거름(고른 장은 늘 보임)
    this.area.addEventListener("input", () => this.#renderCount());

    // 조합 중 input 은 겹쳐 그리기만, 타이머는 compositionend 에서 한 번.
    this.area.addEventListener("input", (e) => this.#changed(!e.isComposing));
    this.area.addEventListener("compositionend", () => this.#typed());
    this.area.addEventListener("keydown", (e) => this.#keydown(e));
    // 목록 잇기는 beforeinput 에서: 한글 조합을 끝내는 Enter 의 keydown 은 브라우저마다 isComposing 이 달라 두 번 들어갈 수 있습니다.
    this.area.addEventListener("beforeinput", (e) => this.#lineBreak(e));
    this.area.addEventListener("click", (e) => {
      const { selectionStart: at, selectionEnd } = this.area;
      if (at !== selectionEnd) return;
      const line = lineIndexAt(this.area.value, at);
      if (this.#onMarker(line, e.clientX, e.clientY)) this.#toggle(line);
    });
    this.area.addEventListener("blur", () => this.#flushAll());
    // 탭을 닫거나 새로고침해도 기록은 끝내지 않습니다: 타이머는 늘 저장소에 있고, 다음 open() 의 idleStep 이 이어 쓸지(30분 안) 끝낼지 정합니다.
    window.addEventListener("pagehide", () => { this.#backup(this.edit); this.#backup(this.leftover); this.#flushAll(); });
    document.addEventListener("visibilitychange", () => (document.hidden ? this.#flushAll() : this.#checkApp()));
    window.addEventListener("focus", () => this.#checkApp());
    // 아직 서버에 닿지 않은 글이 있을 때만 떠나기 전에 묻습니다(백업은 pagehide 가 따로 남김).
    window.addEventListener("beforeunload", (e) => {
      if (![this.edit, this.leftover].some((x) => this.#unsaved(x) && !x.stopped)) return;
      e.preventDefault();
      e.returnValue = "";
    });
    // 다른 탭이 타이머를 바꾸면 이 탭 시계도 맞춥니다.
    window.addEventListener("storage", (e) => {
      if (this.root.hidden || (e.key !== this.timerKey && e.key !== null)) return;
      this.#sync();
      this.#render();
    });
  }

  /** @param {{link:{seedId:string,webKey:string}|null, tree:Object|null, sample:boolean, trial:boolean}} opts */
  open({ link, tree, sample, trial }) {
    this.link = link ?? null;
    this.sample = Boolean(sample);
    this.trial = Boolean(trial) && !this.sample;
    this.local = this.sample || this.trial; // 기록을 보내지 않는 모드
    this.tree = tree ?? null;
    this.msg.textContent = "";
    this.appBusy = false;
    this.lastAppCheck = 0;

    const options = chapterOptions(tree?.categories);
    this.names = new Map(options);

    // 샘플·체험 타이머는 따로 둡니다: 열어도 실제 타이머는 지우거나 덮지 않습니다.
    this.timerKey = this.sample ? `${TIMER_KEY}:sample` : this.trial ? `${TIMER_KEY}:trial` : TIMER_KEY;
    const saved = loadJSON(this.timerKey);
    if (saved && !isValidTypingTimer(saved)) removeKey(this.timerKey);
    // 다른 seed 로 연결했을 때 남은 타이머는 이어 쓰지 않고 그 seed 의 outbox 로 끝냅니다(seedId 없는 옛 타이머는 이어 씀).
    // shortcut: 이 연결의 열쇠로는 다른 seed 에 못 보내 outbox 에 남깁니다. 그 서재로 다시 연결하면 보내집니다.
    this.timer = isValidTypingTimer(saved) && this.#mine(saved) ? saved : null;
    this.timerStored = true; // 저장소에 쓴 타이머가 실제로 남았는지(#sync 가 저장소를 믿어도 되는지)
    if (isValidTypingTimer(saved) && !this.timer) {
      removeKey(this.timerKey);
      const done = endNow(saved);
      if (done) {
        this.#saveOutbox([...this.#outbox(), { ...done, focusSeconds: Math.min(done.focusSeconds, 86_400), seedId: saved.seedId }]);
        this.msg.textContent = `다른 서재(${saved.seedId})에서 쓰던 ${durationText(done.focusSeconds)} 기록은 그 서재로 다시 연결하면 보내요`;
      }
    }

    const ids = options.map(([id]) => id);
    const last = this.timer?.chapterId ?? loadJSON(CHAPTER_KEY);
    this.chapterId = ids.includes(last) ? last : ids[0];
    this.dayNow = todayKey();

    this.root.hidden = false;
    this.inbox = this.local ? this.localDone : [];
    this.#idle(); // 새로고침 뒤 복원한 타이머도 쉰 시간을 바로 판정합니다
    clearInterval(this.tick);
    this.tick = setInterval(() => this.#tick(), 1000);
    this.#pickChapter(this.chapterId);
    this.#render();

    if (!this.local && this.link) {
      this.#loadInbox();
      this.#sendOutbox();
      this.#checkApp();
    }
  }

  /** 서버 웹 기록 편지함(오늘 합계용). 받으면 서버 목록으로 바꾸고(mergeInbox), 늦게 온 옛 응답은 버립니다. */
  #loadInbox() {
    const link = this.link;
    const gen = ++this.inboxGen;
    const knownBefore = new Set(this.inbox.map((s) => s.id));
    fetchWebSessions(link).then((res) => {
      if (gen !== this.inboxGen || this.link !== link || !res.ok || !Array.isArray(res.data?.sessions)) return;
      this.inbox = mergeInbox(res.data.sessions, this.inbox, knownBefore);
      this.#render();
    });
  }

  close() {
    this.#flushAll();
    clearInterval(this.tick);
    this.#drawer(false);
    this.root.hidden = true;
  }

  /** 서재를 받는 동안: 쓰기 화면은 보이되 입력은 막고 한 줄로 알립니다. open() 전에만 부릅니다. */
  loading(text) {
    this.root.hidden = false;
    this.chapterList.replaceChildren();
    this.pageList.replaceChildren();
    this.meta.textContent = "";
    this.msg.textContent = "";
    this.editor.hidden = false;
    this.past.hidden = true;
    this.area.value = "";
    renderInk(this.mirror, "");
    this.area.disabled = true;
    this.save.textContent = text;
  }

  /** 연결한 서재의 고른 장 오늘 면 글. 아직 못 받았거나 쓸 수 없으면 null. */
  todayBody() {
    const edit = this.edit;
    return edit && !edit.local && !edit.stopped && !this.sample && edit.day === this.dayNow ? edit.body : null;
  }

  /** 서재를 다시 받았을 때: 장 이름·면 목록·오늘 합계만 새로 그립니다. 쓰던 글·타이머·고른 장과 면은 그대로. */
  setTree(tree) {
    if (this.root.hidden) return;
    const name = this.names.get(this.chapterId);
    this.tree = tree ?? null;
    this.names = new Map(chapterOptions(tree?.categories));
    if (!this.names.has(this.chapterId)) this.names.set(this.chapterId, name); // 쓰던 장은 목록에서 빠지지 않게
    this.#renderChapters();
    this.#renderPages();
    this.#renderMeta(); // 앱에서 장 이름을 바꿨을 수 있습니다
    if (!this.local && this.link) this.#loadInbox(); // 앱이 가져간 웹 기록은 트리에 들어가므로 편지함도 다시
    this.#render();
  }

  /** 편집기로 포커스(서재의 "쓰기" 버튼·[내 서재] 다시 누름). */
  focus() {
    this.#refocus();
  }

  /** 한 줄 안내(체험 글 안내 등). */
  say(text) {
    this.msg.textContent = text;
  }

  /**
   * 체험 글을 오늘 면 뒤에 붙여(덮지 않음) 보통 저장 흐름으로 보냅니다.
   * onSaved 는 붙인 글이 든 저장이 서버에서 성공했을 때 한 번만 불립니다(실패·재시도 중이면 불리지 않음).
   */
  attach(text, onSaved) {
    const edit = this.todayBody() == null ? null : this.edit;
    const body = edit ? attachTrial(edit.body, text) : null;
    if (body == null || body.length > MAX_CHARS) {
      this.say(body ? "체험 글이 길어 오늘 면에 붙이지 못했어요 · 이 브라우저에 남겨 뒀어요" : "체험 글을 붙이지 못했어요 · 이 브라우저에 남겨 뒀어요");
      return false;
    }
    edit.body = body;
    edit.dirty = true;
    edit.onSaved = onSaved;
    if (!this.editor.hidden) { this.area.value = body; renderInk(this.mirror, body); }
    this.#flush(edit);
    return true;
  }

  /** 쓰던 글을 저장 큐에 올리고 큐가 빌 때까지 기다립니다. */
  flush() {
    this.#flushAll();
    return this.queue;
  }

  /* ── 타이머 ── */

  #tick() {
    this.#idle();
    if (todayKey() !== this.dayNow) this.#newDay();
    if (Date.now() - this.lastAppCheck >= APP_CHECK_MS) this.#checkApp();
    this.#render();
  }

  #idle() {
    this.#sync();
    const old = this.timer;
    const { timer, action, session } = idleStep(old, Date.now());
    if (action === "none") return;
    this.#setTimer(timer);
    if (action === "pause") this.msg.textContent = IDLE_MSG;
    else this.#record(session, old);
  }

  /** 글자가 실제로 바뀐 입력 한 번. */
  #typed() {
    if (this.appBusy || !this.edit || this.editor.hidden) return;
    this.#sync();
    const old = this.timer;
    const { timer, ended } = onInput(old, Date.now(), this.edit.chapterId);
    if (this.msg.textContent === IDLE_MSG) this.msg.textContent = "";
    this.#setTimer(this.link ? { ...timer, seedId: this.link.seedId } : timer);
    if (ended) this.#record(ended, old);
  }

  /** 지금 기록을 마지막 입력 시각에서 끝내고 보냅니다(끝내기·장 바꿈·앱 집중). quiet 면 1분 미만 안내를 생략. */
  #end(quiet = false) {
    if (this.#sync()) { // 다른 탭이 이미 끝냈거나 새 기록을 시작함: 그쪽 타이머는 건드리지 않습니다
      if (!quiet) this.msg.textContent = "다른 탭에서 이미 끝낸 기록이에요";
      this.#render();
      return;
    }
    const old = this.timer;
    if (!old) return;
    this.#setTimer(null);
    return this.#record(endNow(old, Date.now()), old, quiet);
  }

  async #checkApp() {
    if (this.local || !this.link || this.root.hidden) return;
    this.lastAppCheck = Date.now();
    const res = await fetchFocusStatuses(this.link.seedId);
    // 상태를 못 불러오면 웹 타이머를 허용합니다(겹친 시간은 앱이 가져갈 때 뺌).
    const busy = res.ok && isAppFocusing(res.data, this.link.seedId);
    if (busy === this.appBusy) return;
    this.appBusy = busy;
    if (busy) this.#end(true); // 같은 시간을 두 번 세지 않게 웹 기록은 여기서 끊습니다(앱 집중 안내가 대신 보임)
    this.#render();
  }

  /** 다른 탭이 같은 타이머를 더 썼으면 그쪽을, 끝냈거나 바꿨으면 내 것을 버립니다(내 것은 보내지 않음). 버렸으면 true. */
  #sync() {
    let stored;
    try { stored = JSON.parse(localStorage.getItem(this.timerKey)); } catch { return false; } // 저장소가 막히면 이 탭 것만 씁니다
    const { timer, drop } = reconcileTimer(this.timer, stored, this.timerStored);
    this.timer = timer;
    return drop;
  }

  #setTimer(timer) {
    this.timer = timer;
    this.timerStored = timer ? saveJSON(this.timerKey, timer) : removeKey(this.timerKey);
    this.#render();
  }

  /** 버튼이 숨으면 포커스가 body 로 빠지므로 편집기(없으면 장 목록)로 돌려 보냅니다. */
  #refocus() {
    if (this.root.hidden) return;
    if (!this.editor.hidden && !this.area.disabled) this.area.focus();
    else this.chapterList.querySelector("button")?.focus();
  }

  async #record(result, timer, quiet = false) {
    if (!result) { if (!quiet) this.msg.textContent = "1분 미만은 기록되지 않아요"; return; }
    const what = `${this.names.get(timer.chapterId) ?? "미분류"} ${durationText(result.focusSeconds)}`;
    if (this.local) {
      this.localDone.push(result);
      this.#render();
      this.msg.textContent = this.sample
        ? `샘플이라 보내지 않았어요 · 연결된 서재였다면 ${what}이 기록돼요`
        : `체험이라 보내지 않았어요 · 앱과 연결하면 ${what}이 내 책에 쌓여요`;
      return;
    }
    this.msg.textContent = SENDING;
    // 서버는 86,400초 넘는 기록을 거절하므로 하루치로 자릅니다.
    const session = { ...result, focusSeconds: Math.min(result.focusSeconds, 86_400), seedId: timer.seedId ?? this.link?.seedId };
    this.#saveOutbox([...this.#outbox(), session]);
    await this.#sendOutbox();
    const sent = !this.#outbox().some((s) => s.id === session.id);
    const notes = this.msg.textContent === SENDING ? "" : this.msg.textContent; // 보내기 중 생긴 안내(409·연결 끊김 등)
    this.msg.textContent = finishMessage({ what, sent, linked: Boolean(this.link), notes });
  }

  /** 이 연결(seed)의 것인지. seedId 가 없는 옛 항목은 지금 연결의 것으로 봅니다. */
  #mine(item) {
    return !item.seedId || item.seedId === this.link?.seedId;
  }

  #outbox() {
    const list = loadJSON(OUTBOX_KEY);
    return Array.isArray(list) ? list : this.memOutbox;
  }

  #saveOutbox(list) {
    this.memOutbox = list;
    saveJSON(OUTBOX_KEY, list);
  }

  /** 앞 보내기가 끝난 뒤 outbox 를 다시 보냅니다(보내는 중에 더한 기록도 이번에 나감). */
  #sendOutbox() {
    const run = () => this.#sendAll();
    return (this.sendQ = this.sendQ.then(run, run));
  }

  /** outbox 를 차례로 보냅니다. 다시 보내도 서버가 같은 id 를 한 번만 저장합니다. */
  async #sendAll() {
    if (this.local || !this.link) return;
    this.resend.disabled = true;
    const notes = new Set();
    try {
      for (const session of this.#outbox().filter((s) => this.#mine(s))) {
        const { seedId, ...body } = session; // seedId 는 브라우저에서만 씁니다
        const res = await postWebSession(this.link, body);
        const { outbox, dropped } = outboxAfterSend(this.#outbox(), session.id, res.status);
        this.#saveOutbox(outbox);
        if (res.ok) this.inbox = [...this.inbox.filter((s) => s.id !== session.id), body];
        if (dropped) notes.add("기록을 보낼 수 없어서 지웠어요");
        if (res.status === 409) { notes.add("앱을 열어 웹 기록을 가져가 주세요"); break; }
        if (res.status === 403) { this.#lost(); return; }
        if (!res.ok && !dropped) break; // 네트워크 실패 등: 남겨 두고 다음에 다시
      }
      if (notes.size) this.msg.textContent = [...notes].join(" · ");
    } finally {
      this.resend.disabled = false;
      this.#render();
    }
  }

  #render() {
    const now = Date.now();
    const t = this.timer;
    const state = !t ? "idle" : t.pausedAt == null ? "running" : "paused";
    const current = t ? elapsedSeconds(t, now) : 0;
    this.root.dataset.state = state;
    this.clock.textContent = clockText(current);
    this.pauseBtn.hidden = state !== "running";
    this.finishBtn.hidden = state === "idle";
    this.discardBtn.hidden = state === "idle";
    this.longNote.hidden = !(t && isLongTimer(t, now));
    this.busyNote.hidden = !this.appBusy;
    this.dot.setAttribute("aria-label", { idle: "쉬는 중", running: "진행 중", paused: "일시정지" }[state]);
    for (const b of this.chapterList.querySelectorAll("[data-id]")) {
      b.classList.toggle("is-live", state === "running" && t.chapterId === b.dataset.id);
    }

    const today = todayKey();
    const outbox = this.local ? [] : this.#outbox().filter((s) => this.#mine(s));
    const treeTodaySeconds = pagesOf(this.tree?.sessions).find((p) => p.day === today)?.seconds ?? 0;
    const total = todaySeconds({ treeTodaySeconds, inbox: this.inbox, outbox, today, current });
    this.todayTotal.textContent = durationText(total);

    this.outboxRow.hidden = outbox.length === 0;
    this.outboxCount.textContent = `보내지 못한 기록 ${outbox.length}개`;
  }

  /* ── 장·면 ── */

  #drawer(open, focusButton = false) {
    this.root.classList.toggle("is-drawer", open);
    this.drawerBtn.setAttribute("aria-expanded", String(open));
    if (open) this.chapterList.querySelector("[aria-current]")?.focus();
    else if (focusButton) this.drawerBtn.focus();
  }

  #pickChapter(chapterId) {
    if (this.timer && this.timer.chapterId !== chapterId) this.#end(); // 장을 바꾸면 그때까지를 끝냅니다
    this.#flush();
    this.chapterId = chapterId;
    if (!this.local) saveJSON(CHAPTER_KEY, chapterId); // 샘플·체험 장은 내 책의 "마지막 장"이 아닙니다
    this.#renderChapters();
    this.loaded = this.#loadChapter(chapterId);
  }

  /** 목차 나무: 장마다 한 줄, 고른 장 아래에 그 장의 면(날짜) 목록을 펼쳐 둡니다(면 목록 요소를 그 자리로 옮겨 담). */
  #renderChapters() {
    const q = (this.find?.value ?? "").trim().toLowerCase();
    const shown = [...this.names].filter(([id, name]) => !q || id === this.chapterId || name.toLowerCase().includes(q));
    const cats = this.tree?.categories ?? [];
    this.chapterList.replaceChildren(...shown.map(([id, name]) => {
      const li = document.createElement("li");
      const b = document.createElement("button");
      b.type = "button";
      b.className = "studio__item studio__chapter";
      b.dataset.id = id;
      const ico = document.createElement("span");
      ico.className = "studio__chapter-ico";
      ico.setAttribute("aria-hidden", "true");
      ico.style.backgroundColor = cats.find((c) => c.id === id)?.colorHex ?? "#8D8880"; // 장 색(노션 페이지 아이콘 자리)
      const label = document.createElement("span");
      label.textContent = name;
      b.append(ico, label);
      const open = id === this.chapterId;
      b.setAttribute("aria-expanded", String(open));
      if (open) b.setAttribute("aria-current", "true");
      li.append(b);
      if (open) li.append(this.pageList);
      return li;
    }));
    this.#render(); // 타이머가 도는 장 표시
  }

  async #loadChapter(chapterId) {
    this.edit = null;
    this.book = null;
    this.visibility = null;
    if (this.local) this.book = { pages: {} };
    this.#showDay(this.dayNow, true);
    if (this.local || !this.link) return; // 연결이 끊김: 다시 연결할 때까지 쓰지 않음
    await this.queue; // 방금 올린 저장이 끝난 뒤 받아야 옛 글·rev 를 안 받습니다.
    const res = await fetchBook(this.link.seedId, chapterId, this.link);
    if (this.chapterId !== chapterId || this.root.hidden) return; // 그새 장을 바꿨거나 닫음
    if (!res.ok) { this.save.textContent = "글을 불러오지 못했어요"; this.#refocus(); return; }
    this.book = { pages: res.data?.pages ?? {} };
    this.visibility = res.data?.visibility ?? null;
    // 그새 서랍을 열었으면 닫거나 포커스를 뺏지 않습니다
    this.#showDay(this.day, this.day === this.dayNow && !this.root.classList.contains("is-drawer"));
  }

  /** 이 장에 기록(세션)이나 글이 있는 날 + 오늘. 새것이 위. */
  #days() {
    const cats = this.tree?.categories ?? [];
    const own = (this.tree?.sessions ?? []).filter((s) => {
      const id = cats[s[4]]?.id;
      return (this.names.has(id) ? id : UNCATEGORIZED) === this.chapterId;
    });
    const days = new Set([this.dayNow, ...Object.keys(this.book?.pages ?? {}), ...pagesOf(own).map((p) => p.day)]);
    return [...days].filter((d) => d <= this.dayNow).sort().reverse();
  }

  #renderPages() {
    this.pageList.replaceChildren(...this.#days().map((day) => {
      const li = document.createElement("li");
      const b = document.createElement("button");
      b.type = "button";
      b.className = "studio__item";
      b.dataset.day = day;
      const date = new Date(`${day}T12:00:00`);
      b.textContent = `${monthDayText.format(date)} (${weekText.format(date)})${day === this.dayNow ? " · 오늘" : ""}`;
      if (day === this.day) b.setAttribute("aria-current", "page");
      li.append(b);
      return li;
    }));
  }

  /** 오늘 면은 편집기, 지난 면은 읽기 + 덧붙이기. */
  #showDay(day, focus = false) {
    this.#flush();
    this.day = day;
    if (focus) this.#drawer(false);
    this.#renderMeta();
    this.#renderPages();
    const isToday = day === this.dayNow;
    this.editor.hidden = !isToday;
    this.past.hidden = isToday;
    if (!isToday) { this.save.textContent = ""; this.#renderPast(day); return; }

    if (!this.edit && this.book) this.edit = this.#newEdit(day);
    const edit = this.edit;
    this.area.value = edit?.body ?? "";
    renderInk(this.mirror, this.area.value);
    this.#renderCount();
    this.area.disabled = !edit;
    if (!edit) { this.save.textContent = this.link || this.local ? "불러오는 중…" : "연결이 끊겼어요"; return; }
    this.save.textContent = this.sample ? "샘플: 글은 저장하지 않아요" : this.trial ? "체험: 이 브라우저에만 저장돼요" : "저장됨";
    if (focus) {
      this.area.focus();
      this.area.setSelectionRange(this.area.value.length, this.area.value.length); // 열면 오늘 면 끝에 커서
    }
  }

  /** 종이 머리(노션처럼): 위 빵부스러기, 큰 날짜 제목, 속성 줄(집중 · 글자 수 · 공개). */
  #renderMeta() {
    const date = new Date(`${this.day}T12:00:00`);
    const dayTitle = `${monthDayText.format(date)} (${weekText.format(date)})`;
    const chapter = this.names.get(this.chapterId) ?? "미분류";
    this.meta.textContent = `${chapter}  /  ${dayTitle}`;
    if (this.title) this.title.textContent = dayTitle;
    if (!this.props) return;
    const cats = this.tree?.categories ?? [];
    const own = (this.tree?.sessions ?? []).filter((s) => {
      const id = cats[s[4]]?.id;
      return (this.names.has(id) ? id : UNCATEGORIZED) === this.chapterId;
    });
    const seconds = pagesOf(own).find((p) => p.day === this.day)?.seconds ?? 0;
    const rows = [["집중", durationText(seconds)], ["글자 수", ""]];
    const vis = { private: "나만", friends: "친구", public: "모두" }[this.visibility];
    if (vis) rows.push(["공개", vis]);
    this.props.replaceChildren(...rows.map(([k, v]) => {
      const row = document.createElement("div");
      const dt = document.createElement("dt");
      dt.textContent = k;
      const dd = document.createElement("dd");
      dd.textContent = v;
      if (k === "공개") dd.className = "studio__chip";
      row.append(dt, dd);
      return row;
    }));
    this.#renderCount();
  }

  /** 속성 줄의 글자 수: 오늘 면은 쓰는 글, 지난 면은 그날 본문. */
  #renderCount() {
    const dd = this.props?.querySelectorAll("dd")[1];
    if (!dd) return;
    const body = this.day === this.dayNow ? this.area.value : this.book?.pages?.[this.day]?.body ?? "";
    dd.textContent = `${[...body].length.toLocaleString("ko-KR")}자`;
  }

  #newEdit(day) {
    const base = { chapterId: this.chapterId, day, dirty: false, stopped: false, timer: 0 };
    if (this.sample) return { ...base, body: this.sampleBodies.get(`${this.chapterId}/${day}`) ?? "", stopped: true };
    if (this.trial) {
      const draft = loadJSON(TRIAL_KEY);
      return { ...base, body: typeof draft === "string" ? draft : "", local: true };
    }
    if (!this.link) return null; // 403 으로 연결이 끊긴 뒤 자정을 넘김: 다시 연결할 때까지 쓰지 않음
    const page = this.book.pages[day];
    const saved = page?.body ?? "";
    const edit = { ...base, body: saved, saved, rev: page?.rev ?? 0, link: this.link };
    const restored = restoreUnsaved(saved, loadJSON(unsavedKey(this.link.seedId, this.chapterId, day)));
    if (restored == null) return edit;
    this.msg.textContent = "저장하지 못한 글을 되살렸어요";
    Object.assign(edit, { body: restored, dirty: true, timer: setTimeout(() => this.#flush(edit), SAVE_DELAY_MS) });
    return edit;
  }

  #renderPast(day) {
    const page = this.book?.pages?.[day];
    const nodes = [];
    if (!this.book) {
      nodes.push(this.#dim(this.link ? "불러오는 중…" : "연결이 끊겼어요"));
    } else if (page?.body) {
      const body = document.createElement("div");
      body.className = "studio__ink studio__read";
      renderInk(body, page.body);
      nodes.push(body);
    } else if (!page?.addenda?.length) {
      nodes.push(this.#dim("쓴 글이 없어요."));
    }
    if (page?.addenda?.length) {
      const list = document.createElement("ul");
      list.className = "studio__addenda";
      for (const a of page.addenda) {
        const item = document.createElement("li");
        const when = document.createElement("span");
        when.textContent = `덧붙임 · ${shortDay(a.day)}`;
        item.append(when, document.createTextNode(a.text));
        list.append(item);
      }
      nodes.push(list);
    }
    // 지난 면은 굳어서 덧붙이기만(기존 규칙). 샘플·체험은 서버가 없어 덧붙이지 않습니다.
    if (this.book && !this.local && this.link && isFrozen(day, this.dayNow)) nodes.push(this.#addendumForm(day));
    this.past.replaceChildren(...nodes);
  }

  #dim(text) {
    const p = document.createElement("p");
    p.className = "studio__dim";
    p.textContent = text;
    return p;
  }

  #addendumForm(day) {
    const form = document.createElement("form");
    form.className = "studio__add";
    const area = document.createElement("textarea");
    area.className = "studio__add-area";
    area.maxLength = 500;
    area.setAttribute("aria-label", "덧붙일 글");
    area.placeholder = "이 면에 덧붙일 글";
    const send = document.createElement("button");
    send.type = "submit";
    send.className = "btn btn--green btn--label";
    send.textContent = "덧붙이기";
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const text = area.value.trim();
      if (!text || !this.link) return;
      const chapterId = this.chapterId;
      send.disabled = true;
      const res = await addAddendum(this.link.seedId, chapterId, day, text, todayKey(), this.link);
      send.disabled = false;
      if (res.ok) {
        if (this.chapterId !== chapterId) return;
        this.book.pages[day] = res.data.page;
        this.msg.textContent = "덧붙였어요";
        if (this.day === day) this.#showDay(day);
      } else if (res.status === 403) {
        this.#lost();
      } else {
        this.msg.textContent = res.status === 409 ? "이 면에는 더 덧붙일 수 없어요" : "덧붙이지 못했어요. 다시 시도해 주세요";
      }
    });
    form.append(area, send);
    return form;
  }

  /** 자정을 넘기면 쓰던 글 저장을 마친 뒤 새 오늘 면으로 옮깁니다. 못 저장한 어제 글은 leftover 로 남겨 다시 보냅니다. */
  async #newDay() {
    if (this.rolling) return;
    this.rolling = true;
    const was = this.dayNow;
    try {
      this.#flush();
      await this.queue;
    } finally {
      this.rolling = false;
    }
    if (todayKey() === was || this.root.hidden) return;
    const old = this.edit;
    const unsaved = old?.day === was && old.dirty && !old.local && !this.sample;
    if (unsaved) {
      this.leftover = old; // #flushAll·자기 재시도 타이머로 계속 보냅니다
      // 지난 면을 열어도 아직 못 보낸 글이 보이게(저장되면 #save 가 서버 면으로 바꿈)
      if (this.book && this.chapterId === old.chapterId) this.book.pages[old.day] = { ...this.book.pages[old.day], body: old.body };
    }
    this.dayNow = todayKey();
    this.edit = null;
    if (this.day !== was) this.#renderPages(); // 지난 면을 보던 중이면 목록만 새로
    else {
      const focused = document.activeElement === this.area;
      this.#showDay(this.dayNow);
      if (focused) this.area.focus();
      this.msg.textContent = "날짜가 바뀌어 오늘 면으로 옮겼어요";
    }
    if (unsaved) this.#say(old, old.stopped ? "이 면은 더 고칠 수 없어요" : "저장하지 못했어요. 다시 시도할게요");
  }

  /* ── 편집기 ── */

  #changed(typed) {
    const edit = this.edit;
    if (!edit) return;
    edit.body = this.area.value;
    renderInk(this.mirror, edit.body);
    if (this.sample) this.sampleBodies.set(`${edit.chapterId}/${edit.day}`, edit.body);
    edit.dirty = true;
    clearTimeout(edit.timer);
    edit.timer = setTimeout(() => this.#flush(edit), SAVE_DELAY_MS);
    if (typed) this.#typed();
  }

  #keydown(e) {
    // Shift·Alt+Enter 는 목록을 잇지 않는 맨 줄바꿈. 한글 조합 중 Enter 는 keyCode 229 로 와도 Shift 는 실려 오므로 여기서 먼저 정합니다.
    if (e.key === "Enter" || e.keyCode === 229) this.plainEnter = !e.shiftKey && !e.altKey;
    if (e.key !== "Enter" || e.isComposing || e.keyCode === 229) return; // 한글 조합을 끝내는 Enter 는 그대로
    const { selectionStart: at, selectionEnd } = this.area;
    if (at !== selectionEnd || !this.plainEnter || !(e.metaKey || e.ctrlKey)) return;
    // ⌘/Ctrl+Enter: 이 줄 할 일 바꾸기(키보드로 [ ] 누르기)
    if (this.#toggle(lineIndexAt(this.area.value, at))) e.preventDefault();
  }

  /** Enter 로 들어갈 줄바꿈: 목록·할 일 줄이면 다음 기호를 잇고, 빈 기호 줄이면 기호를 지웁니다. */
  #lineBreak(e) {
    if (e.isComposing || (e.inputType !== "insertLineBreak" && e.inputType !== "insertParagraph")) return;
    const plain = this.plainEnter !== false;
    this.plainEnter = true;
    const { selectionStart: at, selectionEnd } = this.area;
    if (!plain || at !== selectionEnd) return;
    const next = continueOnEnter(this.area.value, at);
    if (!next || next.text.length > MAX_CHARS) return;
    e.preventDefault();
    this.#replace(next.text, next.caret);
  }

  #toggle(lineIndex) {
    const v = this.area.value;
    const next = toggleTodo(v, lineIndex);
    if (next === v || this.area.disabled) return false;
    const { selectionStart: a, selectionEnd: b } = this.area;
    this.#replace(next, a);
    this.area.setSelectionRange(a, b); // 기호 길이가 같아 커서 자리 그대로
    return true;
  }

  /** 바뀐 부분만 execCommand 로 넣어 되돌리기(⌘Z)가 살아 있게 합니다. 안 되는 브라우저는 값을 통째로. */
  #replace(next, caret) {
    const v = this.area.value;
    let p = 0;
    while (p < v.length && p < next.length && v[p] === next[p]) p += 1;
    let s = 0;
    while (s < v.length - p && s < next.length - p && v[v.length - 1 - s] === next[next.length - 1 - s]) s += 1;
    const insert = next.slice(p, next.length - s);
    this.area.setSelectionRange(p, v.length - s);
    const ok = document.execCommand(insert ? "insertText" : "delete", false, insert); // 성공하면 input 이벤트가 #changed 를 부릅니다
    if (!ok || this.area.value !== next) { this.area.value = next; this.#changed(true); }
    this.area.setSelectionRange(caret, caret);
  }

  /** 오늘 글과, 자정에 못 보낸 어제 글(leftover)을 함께 저장합니다. */
  #flushAll() {
    this.#flush(this.leftover);
    this.#flush();
  }

  /** 누른 자리가 미러의 "[ ]"/"[x]" 세 글자 위인지(겹친 입력칸 대신 미러 글자 위치로 판정). */
  #onMarker(line, x, y) {
    const mark = this.mirror.children[line]?.querySelector(".ink-mark");
    if (!mark || !/^\[[ x]\]/.test(mark.textContent)) return false;
    const range = document.createRange();
    range.setStart(mark.firstChild, 0);
    range.setEnd(mark.firstChild, 3);
    const r = range.getBoundingClientRect();
    return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
  }

  /** 쓰던 글이 있으면 저장합니다. 1.5초 멈춤·blur·pagehide·탭 숨김·장 바꿈·닫기에서 불립니다. */
  #flush(edit = this.edit) {
    if (!edit) return;
    clearTimeout(edit.timer);
    if (!edit.dirty || edit.stopped) return;
    if (edit.local) { // 체험: 이 브라우저에만
      saveJSON(TRIAL_KEY, edit.body);
      edit.dirty = false;
      return;
    }
    // 저장은 한 줄로: 앞 저장이 끝난 rev 로 다음 저장이 나가야 스스로 409 를 만들지 않습니다.
    // 한 번 throw(예: 포털이 준 JSON 아닌 200)해도 큐가 멈추면 저장·떠나기·자정 넘김이 다 막혀 여기서 받습니다.
    this.queue = this.queue.then(() => this.#save(edit)).catch(() => {
      edit.dirty = true;
      this.#backup(edit);
      this.#say(edit, "저장하지 못했어요. 다시 시도할게요");
      clearTimeout(edit.timer);
      edit.timer = setTimeout(() => this.#flush(edit), RETRY_MS);
    });
  }

  /** 서버에 닿지 않은 글이 있는지(저장 대기·저장 중·실패). */
  #unsaved(edit) {
    return Boolean(edit?.link && !edit.local && edit.body !== edit.saved);
  }

  /** 못 보낸 글은 이 브라우저에 남기고, 다 저장됐으면 지웁니다. 다음에 열 때 #newEdit 이 되살립니다. */
  #backup(edit) {
    if (!edit?.link || edit.local) return;
    const key = unsavedKey(edit.link.seedId, edit.chapterId, edit.day);
    if (this.#unsaved(edit)) saveJSON(key, edit.body); else removeKey(key);
  }

  // shortcut: 자정 직전에 쓴 글은 어제 면(edit.day)에 저장합니다. 서버가 이미 굳힌 면이면 400 으로 멈추고 안내만 합니다(덧붙이기로 옮기지 않음).
  async #save(edit, retry = true) {
    if (!edit.dirty) return;
    const sent = edit.body;
    const hook = edit.onSaved; // 이 저장이 붙인 글을 담고 나갔을 때만(먼저 나간 저장의 성공으로 부르지 않게)
    edit.dirty = false;
    this.#say(edit, "저장하는 중…");
    const res = await saveBookPage(edit.link.seedId, edit.chapterId, edit.day, sent, edit.rev, edit.link);
    if (res.ok) {
      edit.rev = res.data.page.rev;
      edit.saved = sent;
      this.#backup(edit);
      if (hook && edit.onSaved === hook) { edit.onSaved = null; hook(); }
      if (this.book && this.chapterId === edit.chapterId) this.book.pages[edit.day] = res.data.page;
      if (!edit.dirty) {
        this.#say(edit, "저장됨"); // 저장 중에 더 쓴 글이 있으면 dirty 그대로
        if (this.leftover === edit) this.leftover = null;
      }
    } else if (res.status === 409 && res.data?.page) {
      // 다른 기기에서 먼저 고침: 서버 글 뒤에 내 글을 붙여 둘 다 남깁니다.
      edit.rev = res.data.page.rev;
      edit.body = mergeText(res.data.page.body ?? "", edit.body);
      if (this.edit === edit && !this.editor.hidden) { this.area.value = edit.body; renderInk(this.mirror, edit.body); }
      edit.dirty = true;
      if (retry) await this.#save(edit, false);
    } else {
      edit.dirty = true;
      this.#backup(edit);
      if (res.status === 403) { edit.stopped = true; this.#lost(); return; } // 열쇠 무효: 글은 화면에 두고 재시도 중단
      if (res.status === 400) { edit.stopped = true; this.#say(edit, "이 면은 더 고칠 수 없어요"); return; }
      if (res.status === 0) edit.timer = setTimeout(() => this.#flush(edit), RETRY_MS);
      this.#say(edit, "저장하지 못했어요. 다시 시도할게요");
    }
  }

  #say(edit, text) {
    if (this.edit === edit && !this.editor.hidden) this.save.textContent = text;
    else if (this.leftover === edit) this.msg.textContent = `${shortDay(edit.day)} 면: ${text}`;
  }

  /** 서버가 열쇠를 거절(403): 연결을 지우고 다시 연결하도록 안내. */
  #lost() {
    clearLink();
    this.link = null;
    this.msg.textContent = "연결이 끊겼어요. 다시 연결해 주세요";
  }
}
