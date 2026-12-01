/**
 * mockData.js — 오프라인/시연용 샘플 서재
 *
 * 서버(`GET /api/tree/:seed`, `/api/community/*`)와 같은 형태입니다.
 * 세션 한 건 = [시작, 끝, 초, 성장 초, 분야 위치, 얼룩, 권]. 메모는 없습니다(서버에도 없음).
 * 같은 Seed ID 는 언제나 같은 서재가 나오도록 고정 시드 난수를 씁니다.
 */

import { buildVolumes, dayKey } from "./pixelLibrary.js";
import { dotsOf, inkFor } from "./coverRules.js";
import { SAMPLE_COVER_ART } from "./sampleCoverArt.js";
import { currentWeekKeyKST } from "./hallRules.js";

/** 샘플의 "지금"은 페이지를 연 시각입니다. 모든 샘플 기록은 이 시각 전에 끝나고, 최근 기록이 늘 어제·오늘에 있습니다. */
const NOW_MS = Date.now();
const ONE_DAY_MS = 86_400_000;
const THIS_WEEK_KEY = currentWeekKeyKST(new Date(NOW_MS));
/** 이번 주 월요일 0시(KST). 이번 주 값은 이 뒤에 끝난 세션의 합이라 그 사람 서재의 기록과 맞습니다. */
const WEEK_START_MS = Date.parse(`${THIS_WEEK_KEY}T00:00:00+09:00`);
/** 이번 주가 걸친 날 수(월요일 0시 30분이면 1, 일요일 밤이면 7). 이번 주 상한은 하루 6시간 × 이 값. */
export const WEEK_DAYS_SO_FAR = Math.max(1, Math.ceil((NOW_MS - WEEK_START_MS) / ONE_DAY_MS));
/** 이번 주 값의 상한: 누적의 25%, 지난 날마다 6시간. */
export const WEEK_SHARE_MAX = 0.25;
export const WEEK_HOURS_PER_DAY_MAX = 6;

/** 갤러리 카드에 쓰이는 전역 카테고리 색 사전 */
export const GLOBAL_CATEGORIES = Object.freeze([
  { id: "coding", name: "코딩", colorHex: "#1F7A45" },
  { id: "language", name: "언어", colorHex: "#6E3E52" },
  { id: "major", name: "전공", colorHex: "#A86A16" },
  { id: "reading", name: "독서", colorHex: "#2C4A78" },
  { id: "fitness", name: "운동", colorHex: "#B8401C" },
  { id: "design", name: "디자인", colorHex: "#C8643A" },
]);

const CATEGORY_BY_ID = new Map(GLOBAL_CATEGORIES.map((c) => [c.id, c]));

/** 카테고리 분포를 비중 배열로 만듭니다. */
function splitCategories(totalSeconds, weights) {
  const sum = weights.reduce((acc, w) => acc + w.weight, 0) || 1;
  return weights.map((entry) => {
    const category = CATEGORY_BY_ID.get(entry.id);
    return {
      id: entry.id,
      name: category?.name ?? entry.id,
      colorHex: category?.colorHex ?? "#7A5230",
      focusSeconds: Math.round((totalSeconds * entry.weight) / sum),
    };
  });
}

/** 손으로 쓴 유저. 시연에서 눈에 띄는 대표 인물들입니다. */
const HAND_SEEDS = [
  { seedId: "SEED-7F3A29", nickname: "집중하는 상민", hours: 1224, likes: 184, dots: 420, days: 520,
    mix: [{ id: "coding", weight: 55 }, { id: "design", weight: 21 }, { id: "reading", weight: 13 }, { id: "fitness", weight: 7 }, { id: "language", weight: 4 }] },
  { seedId: "SEED-A41C07", nickname: "새벽형 주니어", hours: 2310, likes: 412, dots: 760, days: 760,
    mix: [{ id: "coding", weight: 70 }, { id: "major", weight: 18 }, { id: "reading", weight: 12 }] },
  { seedId: "SEED-B92D55", nickname: "토익 950 간다", hours: 1876, likes: 357, dots: 610, days: 690,
    mix: [{ id: "language", weight: 64 }, { id: "reading", weight: 22 }, { id: "fitness", weight: 14 }] },
  { seedId: "SEED-C13E88", nickname: "전공책 씹어먹기", hours: 980, likes: 142, dots: 330, days: 430,
    mix: [{ id: "major", weight: 72 }, { id: "coding", weight: 18 }, { id: "reading", weight: 10 }] },
  { seedId: "SEED-D77A21", nickname: "야간 러너", hours: 640, likes: 96, dots: 215, days: 300,
    mix: [{ id: "fitness", weight: 48 }, { id: "reading", weight: 30 }, { id: "language", weight: 22 }] },
  { seedId: "SEED-E05B64", nickname: "픽셀 장인", hours: 1540, likes: 523, dots: 540, days: 600,
    mix: [{ id: "design", weight: 58 }, { id: "coding", weight: 30 }, { id: "major", weight: 12 }] },
  { seedId: "SEED-F38C92", nickname: "조용한 독서가", hours: 412, likes: 71, dots: 140, days: 220,
    mix: [{ id: "reading", weight: 76 }, { id: "language", weight: 24 }] },
  { seedId: "SEED-104D1B", nickname: "알고리즘 정복", hours: 3105, likes: 688, dots: 980, days: 880,
    mix: [{ id: "coding", weight: 82 }, { id: "major", weight: 18 }] },
  { seedId: "SEED-2B6E40", nickname: "작심삼일 탈출", hours: 96, likes: 18, dots: 36, days: 60,
    mix: [{ id: "language", weight: 50 }, { id: "fitness", weight: 50 }] },
  { seedId: "SEED-3C8F77", nickname: "논문 스프린트", hours: 1680, likes: 241, dots: 580, days: 610,
    mix: [{ id: "major", weight: 60 }, { id: "coding", weight: 25 }, { id: "reading", weight: 15 }] },
  { seedId: "SEED-4D9028", nickname: "매일 한 시간", hours: 730, likes: 134, dots: 248, days: 365,
    mix: [{ id: "reading", weight: 40 }, { id: "language", weight: 35 }, { id: "fitness", weight: 25 }] },
  { seedId: "SEED-5EA135", nickname: "주말 몰아치기", hours: 288, likes: 44, dots: 98, days: 150,
    mix: [{ id: "coding", weight: 45 }, { id: "design", weight: 40 }, { id: "major", weight: 15 }] },
  { seedId: "SEED-6FB249", nickname: "중간고사 생존", hours: 520, likes: 88, dots: 176, days: 240,
    mix: [{ id: "major", weight: 68 }, { id: "reading", weight: 32 }] },
  { seedId: "SEED-70C356", nickname: "꾸준함이 전부", hours: 2740, likes: 601, dots: 880, days: 820,
    mix: [{ id: "coding", weight: 40 }, { id: "language", weight: 30 }, { id: "major", weight: 20 }, { id: "fitness", weight: 10 }] },
];

/* ── 대량 샘플 유저 생성 ────────────────────────────────────────────────────
 * 14명만으로는 숲이 듬성듬성하고 랭킹·갤러리가 휑해 보입니다. 시연에서 "사람이 실제로
 * 모여 있는 서비스" 느낌이 나도록, 손으로 쓴 유저 뒤에 결정적(deterministic)으로 생성한
 * 유저를 이어 붙여 모두 `SAMPLE_USER_COUNT` 명으로 맞춥니다.
 *
 * 난수 시드가 고정이라 새로고침해도, 어느 기기에서 열어도 같은 사람이 같은 순위에 있습니다.
 */

/** 샘플 유저 총 인원 (손으로 쓴 유저 포함). 서버 피드 상한(200)보다 작게 둡니다. */
const SAMPLE_USER_COUNT = 120;

/** 생성 유저의 난수 시드. 바꾸면 사람들이 전부 바뀝니다. */
const GENERATED_SEED = 20261013;

/** mulberry32 — 같은 시드는 언제나 같은 수열을 냅니다. */
function seededRandom(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const NICK_ADJECTIVES = [
  "새벽형", "야간", "주말", "꾸준한", "느긋한", "집요한", "조용한", "열정적인", "졸린", "부지런한",
  "침착한", "든든한", "작은", "오늘도", "내일은", "끈질긴", "담담한", "명랑한", "진지한", "차분한",
  "용감한", "엉뚱한", "성실한", "단단한", "날랜", "느림보", "깔끔한", "따뜻한", "씩씩한", "묵묵한",
];

const NICK_NOUNS = [
  "개발자", "수험생", "대학원생", "러너", "독서가", "디자이너", "취준생", "직장인", "학부생", "번역가",
  "피아니스트", "코더", "연구원", "작가", "요리사", "여행자", "기획자", "메이커", "게이머", "화가",
  "노마드", "수영인", "등산가", "필사가", "분석가", "편집자", "크리에이터", "도전자", "탐험가", "농부",
];

/** 카테고리 조합의 틀. 첫 항목이 대표 분야이고 비중이 가장 큽니다. */
const CATEGORY_ARCHETYPES = [
  ["coding", "major", "reading"],
  ["coding", "design"],
  ["coding", "language", "fitness"],
  ["language", "reading"],
  ["language", "major"],
  ["major", "reading", "coding"],
  ["major", "language"],
  ["design", "coding", "reading"],
  ["design", "reading"],
  ["reading", "language", "fitness"],
  ["reading", "major"],
  ["fitness", "reading", "language"],
  ["fitness", "coding"],
  ["coding"],
  ["major"],
  ["language"],
];

/** 손으로 쓴 유저 뒤에 이어 붙일 생성 유저를 만듭니다. */
function generateSeeds(count, taken) {
  const random = seededRandom(GENERATED_SEED);
  const usedIds = new Set(taken.map((entry) => entry.seedId));
  const usedNames = new Set(taken.map((entry) => entry.nickname));
  const result = [];

  while (result.length < count) {
    // ── Seed ID: "SEED-" + 16진수 6자리, 서로 겹치지 않게
    const seedId = `SEED-${Math.floor(random() * 0xffffff)
      .toString(16)
      .toUpperCase()
      .padStart(6, "0")}`;
    if (usedIds.has(seedId)) continue;

    // ── 닉네임: "형용사 직업" 또는 "직업 N년차"
    const adjective = NICK_ADJECTIVES[Math.floor(random() * NICK_ADJECTIVES.length)];
    const noun = NICK_NOUNS[Math.floor(random() * NICK_NOUNS.length)];
    const nickname =
      random() < 0.7 ? `${adjective} ${noun}` : `${noun} ${1 + Math.floor(random() * 9)}년차`;
    if (usedNames.has(nickname)) continue;

    // ── 누적 시간: 소수가 아주 많이 하고 대다수는 적게 하는 긴 꼬리 분포.
    // 8시간 ~ 약 4,200시간. 제곱으로 한쪽에 쏠리게 해 상위권이 드물게 나옵니다.
    const skew = random() ** 1.7;
    const hours = Math.max(8, Math.round(8 * 525 ** skew));

    // ── 좋아요: 시간에 대체로 비례하되 편차가 큽니다 (인기는 노력과 꼭 일치하지 않음)
    const likes = Math.round(hours * (0.02 + random() * 0.4) * (0.4 + random() * 1.2));

    // ── 점 수: 앱에서 실제로 심은 도트. 시간의 약 1/3, 너무 작으면 나무 모양이 안 나옵니다.
    const dots = Math.min(1100, Math.max(40, Math.round(hours * (0.27 + random() * 0.12))));

    // ── 활동일: 하루 평균 1~3.5시간
    const days = Math.max(4, Math.min(1400, Math.round(hours / (1 + random() * 2.5))));

    // ── 카테고리: 틀 하나를 고르고 대표 분야에 큰 비중을 줍니다.
    const archetype = CATEGORY_ARCHETYPES[Math.floor(random() * CATEGORY_ARCHETYPES.length)];
    const mix = archetype.map((id, position) => ({
      id,
      weight: position === 0 ? 45 + Math.round(random() * 40) : 8 + Math.round(random() * 22),
    }));

    usedIds.add(seedId);
    usedNames.add(nickname);
    result.push({ seedId, nickname, hours, likes, dots, days, mix });
  }
  return result;
}

/** 갤러리/리더보드에 올릴 유저 원본 정의 (손으로 쓴 유저 + 생성 유저) */
// 칸은 갈수록 귀해져(5,120칸 = 10,000시간) 4,200시간인 사람도 표지의 2/3쯤만 칠합니다. 시간은 줄이지 않습니다.
const COMMUNITY_SEEDS = [
  ...HAND_SEEDS,
  ...generateSeeds(Math.max(0, SAMPLE_USER_COUNT - HAND_SEEDS.length), HAND_SEEDS),
];

/** seedId → 원본 정의 */
const COMMUNITY_SEED_BY_ID = new Map(COMMUNITY_SEEDS.map((entry) => [entry.seedId, entry]));

/** 대표 샘플 (둘러보기 버튼). */
const MAIN_SEED_ID = "SEED-7F3A29";

const treeCache = new Map();

/* ── 샘플 표지 ───────────────────────────────────────────────────────────
 * 모든 샘플이 표지를 가집니다: 풍경 여섯 장(sampleCoverArt.js) 또는 간단한 도형 그림을 4단계(도화지 전체)로.
 * 번 도트(처음엔 5분에 한 칸, 갈수록 귀해짐)만큼만, 드문 색부터 골라 칠한 모습(coverInk)이라 손으로 칠한 듯 보입니다.
 */
const SAMPLE_COVERS = {
  // 누적 상위권은 그림을 정해 둡니다. 1위(차분한 여행자)는 숲속 오두막. 나머지는 seedId 로 고릅니다(coverArtFor).
  "SEED-CE752C": "cabin",
  "SEED-FB0198": "lake",
  "SEED-C7327C": "lighthouse",
  "SEED-C85F4E": "autumn",
  "SEED-104D1B": "desk",
  "SEED-C5D3E6": "camp",
  "SEED-31869C": "cabin",
  "SEED-70C356": "lake",
  "SEED-C84A8C": "lighthouse",
  "SEED-68E75F": "autumn",
  "SEED-A41C07": "desk",
  "SEED-2387DA": "camp",
  "SEED-B92D55": "cabin",
  "SEED-3C8F77": "lake",
  "SEED-BCEC1A": "lighthouse",
  "SEED-E05B64": "autumn",
  "SEED-D8BDCA": "desk",
  "SEED-7F3A29": "camp",
  "SEED-F38C92": "cabin",
  "SEED-5EA135": "lake",
  "SEED-716F39": "lighthouse",
  "SEED-2B6E40": "autumn",
};

const SCENES = Object.values(SAMPLE_COVER_ART);

const hashOf = (text) => [...text].reduce((acc, ch) => (Math.imul(acc, 31) + ch.charCodeAt(0)) >>> 0, 17);

/** 간단한 도형 표지(64×80, tree.cover 형식): 하늘·땅 띠에 해 하나, 네모 몇 개. 같은 seed 는 같은 그림. */
export function shapeCover(seed) {
  const random = seededRandom(seed);
  const pick = (list) => list[Math.floor(random() * list.length)];
  const sky = pick(["4", "9", "1"]);
  const ground = pick(["2", "3", "a"]);
  const sun = pick(["5", "0", "1"]);
  const horizon = 40 + Math.floor(random() * 20);
  const sx = 10 + Math.floor(random() * 44);
  const sy = 8 + Math.floor(random() * 16);
  const r = 4 + Math.floor(random() * 5);
  const boxes = Array.from({ length: 2 + Math.floor(random() * 3) }, () => {
    const w = 6 + Math.floor(random() * 12);
    const h = 6 + Math.floor(random() * 14);
    return { x: Math.floor(random() * (64 - w)), y: horizon - h + 4, w, h, c: pick(["0", "6", "7", "8", "b"]) };
  });
  let out = "";
  for (let y = 0; y < 80; y += 1) {
    for (let x = 0; x < 64; x += 1) {
      const box = boxes.find((b) => x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + b.h);
      out += box ? box.c : (x - sx) ** 2 + (y - sy) ** 2 <= r * r ? sun : y >= horizon ? ground : sky;
    }
  }
  return out;
}

/** 이 샘플의 표지 그림 `{ cells, sketchCount }`. 정해 둔 그림이 없으면 seedId 로 풍경 또는 도형을 고릅니다. */
function coverArtFor(seedId) {
  const named = SAMPLE_COVER_ART[SAMPLE_COVERS[seedId]];
  if (named) return named;
  const h = hashOf(seedId);
  return h % 3 === 0 ? { cells: shapeCover(h), sketchCount: 64 * 80 } : SCENES[h % SCENES.length];
}

/**
 * 샘플 한 명의 서재(`GET /api/tree/:seed` 와 같은 형태).
 * 활동일에 걸쳐 하루 1~3번, 20분~2시간 반짜리 세션을 비중대로 나눠 만들고, 권은 앱 규칙으로 나눕니다.
 */
function buildUserTree(entry) {
  if (treeCache.has(entry.seedId)) return treeCache.get(entry.seedId);
  const random = seededRandom(hashOf(entry.seedId));
  const categories = splitCategories(entry.hours * 3600, entry.mix).map((c) => ({ ...c, focusSeconds: 0 }));
  const weightSum = entry.mix.reduce((acc, m) => acc + m.weight, 0) || 1;
  // 시기(약 한 달)마다 몰두하는 분야가 바뀌어, 권마다 책 색이 달라지게 합니다.
  const pickCategory = (d) => {
    const focus = Math.floor(d / 30) % entry.mix.length;
    const bonus = weightSum * 0.8;
    let r = random() * (weightSum + bonus);
    for (let i = 0; i < entry.mix.length; i += 1) {
      r -= entry.mix[i].weight + (i === focus ? bonus : 0);
      if (r <= 0) return i;
    }
    return entry.mix.length - 1;
  };

  const target = entry.hours * 3600;
  const spanDays = Math.max(1, Math.round(Math.min(entry.days * 1.4, 900)));
  const perDay = target / entry.days;
  const activity = entry.days / spanDays;
  const sessions = [];
  let total = 0;
  const sessionLength = () => Math.round((20 + random() * 130) * 60);
  /** [from, until) 안에 clock 부터 budget 초만큼, 상한 cap 까지 세션을 놓습니다. 끝은 until 을 넘지 않음. */
  const fill = (clock, until, budget, cap, d) => {
    while (budget > 0 && total < cap) {
      const seconds = Math.min(Math.max(600, Math.min(9000, sessionLength())), cap - total, Math.floor((until - clock) / 1000));
      if (seconds < 600) break;
      const start = Math.floor(clock / 1000);
      const weeds = random() < 0.1 ? 1 + Math.floor(random() * 3) : 0;
      sessions.push([start, start + seconds, seconds, seconds, pickCategory(d), weeds, 0, ...(random() < 0.12 ? [Math.floor(random() * 2)] : [])]);
      categories[sessions[sessions.length - 1][4]].focusSeconds += seconds;
      total += seconds;
      budget -= seconds;
      clock += seconds * 1000 + (20 + random() * 180) * 60_000;
    }
  };

  // 이번 주(KST 월요일 0시 ~ 지금): 요일·시각과 상관없이 늘 조금은 있게. 상한은 누적의 25%, 지난 날마다 6시간.
  // 600초를 빼 두는 건 누적이 목표보다 마지막 한 세션(10분 미만)만큼 모자랄 수 있어서입니다.
  const weekCap = Math.min(target * WEEK_SHARE_MAX - 600, WEEK_HOURS_PER_DAY_MAX * 3600 * WEEK_DAYS_SO_FAR);
  for (let i = 0; i < WEEK_DAYS_SO_FAR; i += 1) {
    if (random() > activity) continue; // 쉬는 날
    const dayStart = WEEK_START_MS + i * ONE_DAY_MS;
    const until = Math.min(dayStart + ONE_DAY_MS, NOW_MS);
    let clock = dayStart + (8 + random() * 6) * 3_600_000; // 아침~점심에 시작
    if (clock + 600_000 > until) {
      if (WEEK_DAYS_SO_FAR > 1) continue; // 어제까지 기록이 있으면 오늘은 아직 비워 둠
      // 월요일 이른 시각: 열에 넷쯤만, 자정 뒤 ~ 지금 사이에 시작한 세션(10분 이상이 들어갈 때만)
      if (random() > 0.4 || until - dayStart < 660_000) continue;
      clock = dayStart + 60_000 + random() * (until - dayStart - 660_000);
    }
    fill(clock, until, perDay * (0.5 + random()), weekCap, i);
  }

  // 지난주부터 거꾸로 채워 누적을 맞춥니다(목표 시간을 채우면 그 앞은 비어 있음). 지난주 일요일은 늘 기록이 있습니다.
  for (let d = 0; d < spanDays * 3 && total < target; d += 1) {
    if (random() > activity && d > 0) continue;
    const dayStart = WEEK_START_MS - (d + 1) * ONE_DAY_MS; // 그날 0시(KST)
    fill(dayStart + (8 + Math.floor(random() * 6)) * 3_600_000, dayStart + ONE_DAY_MS, perDay * (0.5 + random()), target, d + 7);
  }
  sessions.sort((a, b) => a[1] - b[1]);
  const volumes = buildVolumes(sessions, (i) => categories[i]?.colorHex ?? null);
  const days = new Set(sessions.map((s) => dayKey(s[1]))).size; // 화면(기록 탭)과 같은 기기 날짜로 셉니다
  const tree = {
    schemaVersion: "2.0",
    seedId: entry.seedId,
    nickname: entry.nickname,
    ownerNickname: entry.nickname,
    exportedAt: new Date(NOW_MS).toISOString(),
    globalFocusSeconds: total,
    sessionCount: sessions.length,
    activeDays: days,
    longestStreakDays: Math.min(days, Math.round(days * (0.08 + random() * 0.27)) + 3),
    weedsGrown: sessions.reduce((sum, s) => sum + s[5], 0),
    categories,
    sessions,
    companions: [{ seedId: "mock-jiwoo", nickname: "책벌레 지우" }, { seedId: "mock-hajun", nickname: "아침형 하준" }],
    volumes,
  };
  const art = coverArtFor(entry.seedId);
  Object.assign(tree, { cover: art.cells, coverStage: 4 });
  tree.coverInk = inkFor(art.cells, Math.min(art.sketchCount, dotsOf(tree)));
  treeCache.set(entry.seedId, tree);
  return tree;
}

const clone = (value) => (typeof structuredClone === "function" ? structuredClone(value) : JSON.parse(JSON.stringify(value)));

/** 대표 샘플 서재 (사본). */
export function getMockTree() {
  return clone(buildUserTree(COMMUNITY_SEED_BY_ID.get(MAIN_SEED_ID)));
}

/** 샘플 한 명의 서재 (사본). 샘플이 아니면 null. 대소문자·공백은 무시합니다. */
export function getMockTreeFor(seedId) {
  const id = typeof seedId === "string" ? seedId.trim().toUpperCase() : "";
  const entry = COMMUNITY_SEED_BY_ID.get(id);
  return entry ? clone(buildUserTree(entry)) : null;
}

/** 샘플 첫 면의 글. 그날 기록 시간과 어긋나지 않게 시간은 말하지 않습니다. */
const SAMPLE_BODIES = [
  "오늘은 끝까지 자리를 지켰다.\n끝나고 나니 책상 위가 조용했다.",
  "처음 몇 분이 제일 길었다. 그다음은 금방 지나갔다.",
  "창밖이 어두워질 때까지 한 가지만 붙잡고 있었다.",
  "어제 막혔던 곳을 오늘은 넘었다. 작은 일이지만 적어 둔다.",
  "핸드폰을 멀리 두니 생각보다 오래 앉아 있었다.",
  "계획한 만큼은 못 했지만, 시작은 했다.",
  "# 오늘 한 일\n- 1장 고쳐 쓰기\n- 참고 글 두 편 읽기\n## 내일\n[x] 자료 모으기\n[ ] 2장 시작",
];

/**
 * 샘플 서재의 책 한 권(네트워크 없이). 첫 날은 글+덧붙임, 둘째 날은 가려진 면.
 * `GET /api/book/:seed/:n` 과 같은 형태. 권마다(첫 날짜로) 다른 글이 나옵니다.
 */
export function getMockBook(days) {
  const pages = {};
  if (days[0]) {
    pages[days[0]] = {
      body: SAMPLE_BODIES[hashOf(days[0]) % SAMPLE_BODIES.length],
      rev: 2,
      updatedAt: 0,
      addenda: [{ day: days[1] ?? days[0], text: "나중에 보니 이날이 시작이었다." }],
    };
  }
  if (days[1]) pages[days[1]] = { hidden: true };
  return { visibility: "friends", hidden: false, pages };
}

/** 서고·갤러리·랭킹용 사람 목록. `GET /api/community/feed` 와 같은 형태. */
export const MOCK_COMMUNITY_FEED = Object.freeze(
  COMMUNITY_SEEDS.map((entry, index) => {
    const tree = buildUserTree(entry);
    const sorted = tree.categories.slice().sort((a, b) => b.focusSeconds - a.focusSeconds);
    const last = tree.volumes[tree.volumes.length - 1];
    return Object.freeze({
      seedId: entry.seedId,
      nickname: entry.nickname,
      totalFocusSeconds: tree.globalFocusSeconds,
      weekFocusSeconds: tree.sessions.reduce((sum, s) => sum + (s[1] * 1000 > WEEK_START_MS ? s[2] : 0), 0),
      weekStart: THIS_WEEK_KEY,
      level: Math.max(1, Math.floor((1 + Math.sqrt(1 + (8 * tree.globalFocusSeconds) / 3600)) / 2)),
      likes: entry.likes,
      activeDays: tree.activeDays,
      primaryCategory: sorted[0] ?? null,
      categories: sorted,
      shelf: { count: tree.volumes.length, colors: tree.volumes.map((v) => v.hex), progress: last.progress, hasPages: true },
      // 최신순 정렬용: 손으로 쓴 사람은 촘촘하게, 생성한 사람은 최근 3주에 흩뜨립니다.
      syncedAt: new Date(
        NOW_MS - (index < HAND_SEEDS.length ? index * 5 : HAND_SEEDS.length * 5 + random01(index) * 21 * 24) * 3_600_000,
      ).toISOString(),
    });
  }),
);

function random01(index) {
  const x = Math.sin(index * 7.31 * 12.9898) * 43758.5453;
  return x - Math.floor(x);
}

/** 전역 집계 통계. `GET /api/community/stats` 와 같은 형태. */
export const MOCK_COMMUNITY_STATS = Object.freeze(buildCommunityStats());

/**
 * 피드에서 전역 통계를 집계합니다.
 *
 * Worker 쪽 집계와 같은 식을 쓰므로, 목 데이터로 본 화면과 실데이터로 본
 * 화면의 숫자 의미가 달라지지 않습니다.
 */
function buildCommunityStats() {
  // 각자의 샘플 서재에서 셉니다: 랭킹·통계 숫자가 그 사람 서재의 숫자와 같게.
  const users = COMMUNITY_SEEDS.map((entry) => {
    const tree = buildUserTree(entry);
    return { totalSeconds: tree.globalFocusSeconds, days: tree.activeDays, categories: tree.categories };
  });

  const userCount = users.length;
  const totalFocusSeconds = users.reduce((sum, u) => sum + u.totalSeconds, 0);

  // 카테고리별 전역 점유율
  const byCategory = new Map();
  for (const user of users) {
    for (const slice of user.categories) {
      byCategory.set(slice.id, (byCategory.get(slice.id) ?? 0) + slice.focusSeconds);
    }
  }

  const categoryShare = [...byCategory.entries()]
    .map(([id, seconds]) => {
      const category = CATEGORY_BY_ID.get(id);
      return {
        id,
        name: category?.name ?? id,
        colorHex: category?.colorHex ?? "#7A5230",
        focusSeconds: Math.round(seconds),
        share: totalFocusSeconds > 0 ? (seconds / totalFocusSeconds) * 100 : 0,
      };
    })
    .sort((a, b) => b.focusSeconds - a.focusSeconds);

  // 일일 평균: 유저별 (총 집중 / 활동일) 의 평균
  const dailyAverages = users
    .filter((u) => u.days > 0)
    .map((u) => u.totalSeconds / u.days);
  const averageDailySeconds =
    dailyAverages.length > 0
      ? dailyAverages.reduce((a, b) => a + b, 0) / dailyAverages.length
      : 0;

  return {
    userCount,
    totalFocusSeconds,
    averageFocusSeconds: userCount > 0 ? Math.round(totalFocusSeconds / userCount) : 0,
    averageDailySeconds: Math.round(averageDailySeconds),
    medianFocusSeconds: median(users.map((u) => u.totalSeconds)),
    categoryShare,
    updatedAt: new Date(NOW_MS).toISOString(),
  };
}

/** 중앙값 (짝수 개면 두 값의 평균) */
function median(values) {
  if (values.length === 0) return 0;
  const sorted = values.slice().sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? Math.round((sorted[mid - 1] + sorted[mid]) / 2)
    : sorted[mid];
}

/** 피드 사본을 반환 (렌더러가 원본을 변형하지 못하도록) */
export function getMockCommunityFeed() {
  return clone(MOCK_COMMUNITY_FEED);
}

/** 전역 통계 사본을 반환 */
export function getMockCommunityStats() {
  return clone(MOCK_COMMUNITY_STATS);
}
