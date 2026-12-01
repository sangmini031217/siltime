// 첫 화면 순위표(OP.GG 처럼): 이번 주 / 전체 순위와 많이 한 과목 막대.
import { currentWeekKeyKST, totalRank, weekRank, weekSecondsOf } from "./hallRules.js";
import { coverElement, drawCover } from "./coverView.js";
import { formatDuration, formatHours, formatPercent } from "./statsRenderer.js";

/** 순위표 한 줄씩. 이번 주 값은 이번 주(KST 월요일부터)에 쌓인 것만, 아니면 0. */
export function rankRows(users, mode, now = new Date(), limit = 10) {
  const list = Array.isArray(users) ? users : [];
  const key = currentWeekKeyKST(now);
  const sorted = mode === "total" ? totalRank(list) : weekRank(list, now);
  return sorted.slice(0, limit).map((u, i) => ({
    rank: i + 1,
    seedId: u.seedId,
    name: u.nickname || u.seedId,
    weekSeconds: weekSecondsOf(u, key),
    totalSeconds: Number(u.totalFocusSeconds) || 0,
    isSample: Boolean(u.isSample),
  }));
}

/** 순위를 매길 사람들: 실제 사람이 있는 화면이면 빈자리 채운 샘플은 빼고, 샘플 화면(서버 꺼짐·샘플 미리보기)이면 그대로. */
export function rankPool(view) {
  const users = Array.isArray(view?.users) ? view.users : [];
  return view?.isSample ? users : users.filter((u) => !u.isSample);
}

const el = (tag, className, text) => {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text != null) e.textContent = text;
  return e;
};

/**
 * host 를 순위표 + 많이 한 과목으로 다시 그립니다.
 * store: 표지 저장소(observe 로 작은 표지·도화지 칩을 채움). onOpen(user): 행을 누르면.
 */
export function renderRankBoard(host, { users, stats, mode = "week", onOpen, onMode, store, now = new Date() }) {
  store?.disconnect();
  const byId = new Map((users ?? []).map((u) => [u.seedId, u]));
  const rows = rankRows(users, mode, now);

  const board = el("div", "board__rank");
  const head = el("div", "board__head");
  head.append(el("h2", "board__title", mode === "total" ? "전체 집중 순위" : "이번 주 집중 순위"));
  const modes = el("div", "board__modes");
  for (const [m, label] of [["week", "이번 주"], ["total", "전체"]]) {
    const b = el("button", "board__mode", label);
    b.type = "button";
    b.setAttribute("aria-pressed", String(m === mode));
    b.addEventListener("click", () => onMode?.(m));
    modes.append(b);
  }
  head.append(modes);
  board.append(head);

  if (!rows.length) {
    board.append(el("p", "board__empty", "아직 순위에 오른 사람이 없어요"));
  } else {
    const table = el("table", "board__table");
    const thead = el("thead");
    const hr = el("tr");
    for (const t of ["순위", "이름", "도화지", "이번 주", "누적"]) hr.append(el("th", null, t));
    thead.append(hr);
    const tbody = el("tbody");
    for (const r of rows) {
      const tr = el("tr", "board__row");
      tr.tabIndex = 0;
      tr.setAttribute("role", "link");
      tr.setAttribute("aria-label", `${r.rank}위 ${r.name}, 이번 주 ${formatDuration(r.weekSeconds)}, 누적 ${formatHours(r.totalSeconds)}`);
      const open = () => onOpen?.(byId.get(r.seedId));
      tr.addEventListener("click", open);
      tr.addEventListener("keydown", (e) => { if (e.key === "Enter") open(); });

      const nameCell = el("td", "board__name");
      const thumb = coverElement({ size: "small", label: `${r.name}의 표지` });
      thumb.classList.add("board__cover");
      const nm = el("span", "board__nick", r.name);
      nameCell.append(thumb, nm);
      if (r.isSample) nameCell.append(el("span", "board__sample", "샘플"));
      const stage = el("td", "board__stage");
      store?.observe(thumb, r.seedId, (info) => {
        drawCover(thumb.querySelector("canvas"), info);
        if (info?.cells) stage.replaceChildren(el("span", "board__chip", `${info.width}×${info.height}`));
      });

      tr.append(el("td", "board__no", String(r.rank)), nameCell, stage,
        el("td", "board__num", formatDuration(r.weekSeconds)), el("td", "board__num", formatHours(r.totalSeconds)));
      tbody.append(tr);
    }
    table.append(thead, tbody);
    board.append(table);
  }

  const side = el("div", "board__side");
  side.append(el("h2", "board__title", "많이 한 과목"));
  const shares = (stats?.categoryShare ?? []).slice(0, 6);
  if (!shares.length) side.append(el("p", "board__empty", "아직 모인 기록이 없어요"));
  for (const c of shares) {
    const row = el("div", "board__share");
    const top = el("div", "board__share-top");
    top.append(el("span", null, c.name), el("b", null, formatPercent(c.share)));
    const track = el("div", "board__track");
    const fill = el("span", "board__fill");
    fill.style.width = `${Math.max(0, Math.min(100, Number(c.share) || 0))}%`;
    fill.style.backgroundColor = c.colorHex || "";
    track.append(fill);
    row.append(top, track);
    side.append(row);
  }

  host.replaceChildren(board, side);
}
