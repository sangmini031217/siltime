// 전적 페이지의 "최근 집중 기록" 줄(OP.GG 경기 기록처럼): 날짜·과목별로 묶은 집중 시간.
import { pagesOf } from "./pixelLibrary.js";
import { formatDuration } from "./statsRenderer.js";

const UNKNOWN = { name: "미분류", colorHex: "#8D8880" };

/** 날짜(최신 먼저)·과목(긴 것 먼저)별 합계. 세션 행은 s[2] 초, s[4] 카테고리 위치. */
export function recentSessions(tree, limit = 20) {
  const cats = Array.isArray(tree?.categories) ? tree.categories : [];
  const out = [];
  for (const page of pagesOf(tree?.sessions ?? []).reverse()) {
    const byCat = new Map();
    for (const s of page.sessions) byCat.set(s[4], (byCat.get(s[4]) ?? 0) + (Number(s[2]) || 0));
    const rows = [...byCat].map(([i, seconds]) => {
      const c = cats[i] ?? UNKNOWN;
      return { day: page.day, chapter: c.name || UNKNOWN.name, colorHex: c.colorHex || UNKNOWN.colorHex, seconds };
    });
    out.push(...rows.sort((a, b) => b.seconds - a.seconds));
    if (out.length >= limit) break;
  }
  return out.slice(0, limit);
}

const dayText = new Intl.DateTimeFormat("ko-KR", { month: "long", day: "numeric", weekday: "short" });

/** host 를 기록 줄로 다시 그립니다. 없으면 안내 한 줄. */
export function renderMatches(host, rows) {
  const items = rows.map((r) => {
    const li = document.createElement("li");
    li.className = "match";
    li.style.setProperty("--match-color", r.colorHex);
    const chapter = document.createElement("b");
    chapter.className = "match__chapter";
    chapter.textContent = r.chapter;
    const day = document.createElement("span");
    day.className = "match__day";
    day.textContent = dayText.format(new Date(`${r.day}T12:00:00`));
    const time = document.createElement("span");
    time.className = "match__time";
    time.textContent = formatDuration(r.seconds);
    li.append(chapter, day, time);
    return li;
  });
  if (!items.length) {
    const p = document.createElement("li");
    p.className = "match match--empty";
    p.textContent = "아직 집중 기록이 없어요";
    items.push(p);
  }
  host.replaceChildren(...items);
}
