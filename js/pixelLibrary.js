/**
 * 도트 서재 그림 — 앱 `BookLayout`·`LibraryArt`·`PixelBookView` 를 그대로 옮긴 것.
 * 같은 시드라 웹과 앱의 나무결·책 자리가 같습니다. 검사: pixelLibrary.test.mjs
 *
 * 좌표는 도트 단위(책장 112 × 240). 화면에서는 캔버스를 `image-rendering: pixelated` 로 키웁니다.
 */

export const SHELF_W = 112;
export const SHELF_H = 240;
export const TOTAL_VOLUMES = 60;
const POST_W = 4;
const BOARD_T = 4;
const POST_X = [0, 36, 72, 108];
const BOARD_Y = [14, 58, 102, 146, 190, 234];
const BOOKS_PER_CUBBY = 4;

/** 갈색 10단계 (어두움 → 밝음). */
export const WOOD = [
  [18, 9, 4], [30, 15, 6], [44, 22, 9], [60, 31, 13], [78, 41, 17],
  [96, 52, 22], [116, 64, 27], [136, 77, 33], [156, 92, 41], [176, 110, 52],
];

/** 책 5색: 밝음·기본·띠·어둠·중간. */
const BOOK_COLORS = [
  [0xb8401c, { light: "#E0743A", base: "#B8401C", band: "#F0A060", dark: "#5E1A0A", mid: "#CC5626" }],
  [0x1f7a45, { light: "#3FB46D", base: "#1F7A45", band: "#7FD9A0", dark: "#0B3D22", mid: "#2B8F55" }],
  [0xa86a16, { light: "#D9A040", base: "#A86A16", band: "#F2C878", dark: "#553308", mid: "#BF7E22" }],
  [0x6e3e52, { light: "#9C6A7E", base: "#6E3E52", band: "#C79AAC", dark: "#341A24", mid: "#83506A" }],
  [0x2c4a78, { light: "#4F74AD", base: "#2C4A78", band: "#8EB0E0", dark: "#14243E", mid: "#3A5C8F" }],
];
export const PLAIN_BOOK = { light: "#A8784A", base: "#7A5230", band: "#D2A774", dark: "#3A2414", mid: "#8C603A" };

/** 분야 색(hex)을 가장 가까운 책 색으로. 없으면 가죽 갈색. */
export function bookColor(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex ?? "").trim());
  if (!m) return PLAIN_BOOK;
  const v = parseInt(m[1], 16);
  const rgb = (n) => [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  const [r, g, b] = rgb(v);
  let best = BOOK_COLORS[0];
  let bestD = Infinity;
  for (const entry of BOOK_COLORS) {
    const [r1, g1, b1] = rgb(entry[0]);
    const d = (r - r1) ** 2 + (g - g1) ** 2 + (b - b1) ** 2;
    if (d < bestD) { bestD = d; best = entry; }
  }
  return best[1];
}

/* ── 책 자리 ─────────────────────────────────────────── */

/** 채우는 순서의 칸: 단 3 → 4 → 2 → 5 → 1, 각 단에서 가운데 → 오른쪽 → 왼쪽. */
export const CUBBIES = [2, 3, 1, 4, 0].flatMap((row) =>
  [1, 2, 0].map((column) => ({
    row, column,
    minX: POST_X[column] + POST_W, maxX: POST_X[column + 1],
    minY: BOARD_Y[row] + BOARD_T, maxY: BOARD_Y[row + 1],
  })),
);

const M64 = (1n << 64n) - 1n;
/** 앱 `BookLayout.hash` (splitmix64). */
function bookHash(n) {
  let z = (BigInt(n) + 0x9e3779b9n) & M64;
  z = ((z ^ (z >> 30n)) * 0xbf58476d1ce4e5b9n) & M64;
  z = ((z ^ (z >> 27n)) * 0x94d049bb133111ebn) & M64;
  return z ^ (z >> 31n);
}

/** 책 `count` 권의 자리. `leaningLast` 면 마지막 권이 왼쪽으로 기대어 섭니다. */
export function bookSlots(count, leaningLast) {
  const total = Math.min(Math.max(count | 0, 0), CUBBIES.length * BOOKS_PER_CUBBY);
  const cursor = new Map();
  const out = [];
  for (let index = 0; index < total; index += 1) {
    const cubbyIndex = Math.floor(index / BOOKS_PER_CUBBY);
    const cubby = CUBBIES[cubbyIndex];
    const start = cursor.get(cubbyIndex) ?? cubby.minX + 1;
    const width = index < 30 ? 6 : 7;
    const height = 31 + Number(bookHash(index) % 6n);
    const leans = leaningLast && index === total - 1;
    const room = cubby.maxX - (start + width);
    const offset = leans ? Math.max(0, Math.min(Math.round(height * 0.14), room)) : 0;
    const x = start + offset;
    out.push({ cubby: cubbyIndex, x, baseY: cubby.maxY, width, height,
      lean: offset > 0 ? offset / (height - 1) : 0, leanOffset: offset });
    cursor.set(cubbyIndex, x + width);
  }
  return out;
}

/* ── 책장 비트맵 ─────────────────────────────────────── */

function hash01(x, y, s) {
  let n = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(s, 982451653)) | 0;
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function valueNoise(x, y, s) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const a = hash01(xi, yi, s), b = hash01(xi + 1, yi, s), c = hash01(xi, yi + 1, s), d = hash01(xi + 1, yi + 1, s);
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

function woodColor(x, y, light, seed) {
  const grain = valueNoise(x * 0.9, y * 0.05, seed) * 0.55
    + valueNoise(x * 2.2, y * 0.12, seed + 7) * 0.3
    + hash01(x, y, seed) * 0.15;
  const v = Math.min(0.999, Math.max(0, light * (0.55 + 0.6 * grain)));
  return WOOD[Math.floor(v * WOOD.length)];
}

/** 책장 RGBA 픽셀. 가로 `widthDots`(최소 112) × 240. 넓으면 양옆이 옆판. */
export function shelfPixels(widthDots) {
  const w = Math.max(SHELF_W, widthDots | 0);
  const h = SHELF_H;
  const side = Math.floor((w - SHELF_W) / 2);
  const px = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const lx = x - side;
      const glob = 0.95 - (0.45 * x) / w - 0.25 * Math.abs(y / h - 0.45);
      let color;
      const post = POST_X.findIndex((p) => lx >= p && lx < p + POST_W);
      const board = BOARD_Y.findIndex((b) => y >= b && y < b + BOARD_T);
      if (lx < 0 || lx >= SHELF_W) {
        const edgeShade = lx === -1 || lx === SHELF_W ? 0.55 : 1;
        color = woodColor(x * 3, y, glob * 0.9 * edgeShade, 11);
      } else if (post >= 0) {
        const edge = lx - POST_X[post];
        let light = glob * 0.95;
        if (edge === 0) light *= 1.25;
        if (edge === POST_W - 1) light *= 0.55;
        color = woodColor(x * 3, y, light, 11);
      } else if (board >= 0) {
        const dy = y - BOARD_Y[board];
        color = woodColor(x, y * 4, glob * (dy === 0 ? 1.3 : dy === 1 ? 1.05 : 0.8), 23);
      } else {
        let column = 0;
        for (let i = 0; i < POST_X.length; i += 1) if (lx >= POST_X[i]) column = i;
        const cx0 = POST_X[column] + POST_W - 1;
        const cx1 = POST_X[Math.min(column + 1, POST_X.length - 1)];
        let top = 0;
        for (const b of BOARD_Y) if (y >= b + BOARD_T) top = b + BOARD_T;
        const fromTop = y - top;
        const fx = (lx - cx0) / Math.max(cx1 - cx0, 1);
        let light = glob * 0.62;
        light *= 0.45 + 0.55 * Math.min(1, fromTop / 12);
        light *= 1 - 0.55 * Math.pow(fx, 2.2);
        if (lx - cx0 < 2) light *= 1.35;
        if (lx - cx0 < 3 && fromTop > 2) light *= 1.1;
        light *= 0.85 + 0.3 * Math.exp(-Math.pow((fx - 0.32) / 0.35, 2));
        if (y < BOARD_Y[0]) light *= 0.55;
        color = woodColor(x, y, light, 31);
      }
      const i = (y * w + x) * 4;
      px[i] = color[0]; px[i + 1] = color[1]; px[i + 2] = color[2]; px[i + 3] = 255;
    }
  }
  return { width: w, height: h, data: px };
}

const shelfCache = new Map();
/** 브라우저 전용: 책장 그림 캔버스(폭별 캐시). */
export function shelfCanvas(widthDots) {
  const w = Math.max(SHELF_W, widthDots | 0);
  if (!shelfCache.has(w)) {
    const { data, height } = shelfPixels(w);
    const canvas = document.createElement("canvas");
    canvas.width = w; canvas.height = height;
    canvas.getContext("2d").putImageData(new ImageData(data, w, height), 0, 0);
    shelfCache.set(w, canvas);
  }
  return shelfCache.get(w);
}

/**
 * 도트 책 한 권 (앱 `PixelBookView`). (ox, oy) 는 책 자리 왼쪽 위(기운 만큼 포함) 도트 좌표.
 * `progress` < 1 이면 위쪽 안 쓴 부분을 어둡게.
 */
export function drawBook(ctx, slot, color, progress, ox, oy) {
  const h = slot.height, w = slot.width;
  const litFrom = Math.round(h * (1 - Math.min(Math.max(progress, 0), 1)));
  for (let i = 0; i < h; i += 1) {
    const shift = Math.round((h - 1 - i) * slot.lean);
    for (let j = 0; j < w; j += 1) {
      let c = color.base;
      if (j === 0) c = color.light;
      if (j === 1) c = color.mid;
      if (j === w - 1) c = color.dark;
      if (i === 0 || i === h - 1) c = color.dark;
      if ((i === 4 || i === 5 || i === h - 6 || i === h - 5) && j > 0 && j < w - 1) c = color.band;
      if (i > 9 && i < 15 && j > 1 && j < w - 2) c = (i + j) % 2 === 0 ? color.band : color.base;
      ctx.fillStyle = c;
      ctx.fillRect(ox + slot.leanOffset - shift + j, oy + i, 1, 1);
      if (i < litFrom) {
        ctx.fillStyle = "rgba(0,0,0,0.55)";
        ctx.fillRect(ox + slot.leanOffset - shift + j, oy + i, 1, 1);
      }
    }
  }
  ctx.fillStyle = "rgba(0,0,0,0.5)";
  ctx.fillRect(ox + slot.leanOffset + w, oy + h - 3, 2, 3);
}

/* ── 권 계산 ─────────────────────────────────────────── */

/** 앱 `Curve(totalDots: 60, first: 3600)` — 목표 10,000시간. */
const GOAL = 36000000;
const FIRST = 3600;
const STEP = (2 * (GOAL - TOTAL_VOLUMES * FIRST)) / (TOTAL_VOLUMES * (TOTAL_VOLUMES - 1));
export const volumeThreshold = (k) => k * FIRST + (STEP * k * (k - 1)) / 2;

/** 누적 성장 초 → { finished, progress } (지금 권 진행 0..1). */
export function volumeProgress(seconds) {
  let finished = 0;
  while (finished < TOTAL_VOLUMES && volumeThreshold(finished + 1) <= seconds) finished += 1;
  const progress = finished < TOTAL_VOLUMES
    ? Math.min(Math.max((seconds - volumeThreshold(finished)) / (FIRST + STEP * finished), 0), 1) : 1;
  return { finished, progress };
}

/**
 * 한 사람의 책장에 꽂을 권 목록 `[{ index, hex, progress, sessions }]`.
 * 새 형식은 `tree.volumes` + `tree.sessions`(7번째 값 = 권), 옛 형식은 누적 시간으로
 * 권 수만 세고 상위 분야 색을 돌려 칠합니다(앱 친구 서재와 같은 규칙). `sessions` 는 null.
 */
export function volumesOf(tree) {
  const vols = Array.isArray(tree?.volumes) ? tree.volumes : [];
  const sessions = Array.isArray(tree?.sessions) && tree.sessions.length ? tree.sessions : null;
  if (vols.length) {
    return vols.map((v, k) => ({
      index: k + 1, hex: v.hex ?? null, progress: v.progress ?? 1,
      start: v.start ?? null, end: v.end ?? null,
      sessions: sessions ? sessions.filter((s) => s[6] === k + 1) : null,
    }));
  }
  // 서버(worker.js)는 동기화 때 volumes 를 버리고 sessions 만 둡니다: 앱과 같은 규칙으로 권을 다시 나눕니다(사본에서).
  if (sessions) {
    const copies = sessions.filter(Array.isArray).map((s) => [...s]).sort((a, b) => a[1] - b[1]);
    const volumes = buildVolumes(copies, (i) => tree.categories?.[i]?.colorHex ?? null);
    return volumesOf({ ...tree, sessions: copies, volumes });
  }
  const seconds = Number(tree?.globalFocusSeconds ?? tree?.totalFocusSeconds) || 0;
  const colors = (tree?.categories ?? []).filter((c) => c.focusSeconds > 0)
    .sort((a, b) => b.focusSeconds - a.focusSeconds).slice(0, 3).map((c) => c.colorHex);
  return fromShelf({ ...shelfCount(seconds), colors: null }, colors);
}

/** 인덱스 요약 `shelf: { count, colors, progress }` → 권 목록 (갤러리·서고용, 면 없음). */
export function volumesFromShelf(shelf) {
  if (!shelf || !(shelf.count > 0)) return [];
  return fromShelf(shelf, null);
}

function shelfCount(seconds) {
  const { finished, progress } = volumeProgress(seconds);
  return { count: finished < TOTAL_VOLUMES ? finished + 1 : TOTAL_VOLUMES, progress };
}

function fromShelf(shelf, cycle) {
  const count = Math.min(shelf.count, TOTAL_VOLUMES);
  return Array.from({ length: count }, (_, k) => ({
    index: k + 1,
    hex: cycle ? (cycle.length ? cycle[(k * 7 + Math.floor(k / 3)) % cycle.length] : null) : (shelf.colors?.[k] ?? null),
    progress: k === count - 1 ? (shelf.progress ?? 1) : 1,
    start: null, end: null, sessions: null,
  }));
}

/** 그 날(로컬) `YYYY-MM-DD`. */
export function dayKey(epochSeconds) {
  const d = new Date(epochSeconds * 1000);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** 세션들을 끝난 날로 묶은 면 `[{ day, sessions, seconds, weeds }]` (날짜 순). */
export function pagesOf(sessions) {
  const map = new Map();
  for (const s of sessions ?? []) {
    const day = dayKey(s[1]);
    if (!map.has(day)) map.set(day, { day, sessions: [], seconds: 0, weeds: 0 });
    const page = map.get(day);
    page.sessions.push(s);
    page.seconds += s[2];
    page.weeds += s[5];
  }
  return [...map.values()].sort((a, b) => (a.day < b.day ? -1 : 1));
}

/**
 * 세션 배열(끝난 순서)을 권으로 나눕니다 — 앱 `VolumeIndex.volumes` 와 같은 규칙.
 * 각 세션의 7번째 값(권)을 채우고, 동기화 형식의 `volumes` 를 돌려줍니다.
 * `colorOf(categoryIndex)` → hex 또는 null. 샘플 데이터용.
 */
export function buildVolumes(sessions, colorOf) {
  const volumes = [];
  let current = [];
  let cumulative = 0;
  const pack = (list, progress) => {
    const totals = new Map();
    for (const s of list) {
      const hex = colorOf(s[4]);
      if (hex) totals.set(hex, (totals.get(hex) ?? 0) + s[2]);
    }
    let hex = null;
    let best = -1;
    for (const [key, value] of totals) if (value > best || (value === best && key < hex)) { hex = key; best = value; }
    return { i: volumes.length + 1, hex, start: list[0]?.[0] ?? 0, end: list[list.length - 1]?.[1] ?? 0,
      seconds: list.reduce((sum, s) => sum + s[2], 0), progress, list };
  };
  for (const s of sessions) {
    if (volumes.length >= TOTAL_VOLUMES) {
      const last = volumes.pop();
      s[6] = TOTAL_VOLUMES;
      volumes.push({ ...pack([...last.list, s], 1), i: TOTAL_VOLUMES });
      continue;
    }
    current.push(s);
    cumulative += Math.max(s[3], 0);
    while (volumes.length < TOTAL_VOLUMES && volumeThreshold(volumes.length + 1) <= cumulative + 0.5) {
      for (const c of current) c[6] = volumes.length + 1;
      volumes.push(pack(current, 1));
      current = [];
    }
  }
  if (volumes.length < TOTAL_VOLUMES) {
    const k = volumes.length + 1;
    const into = cumulative - volumeThreshold(k - 1);
    for (const c of current) c[6] = k;
    volumes.push(pack(current, Math.min(Math.max(into / (FIRST + STEP * (k - 1)), 0), 0.999)));
  }
  return volumes.map(({ list, ...v }) => v);
}
