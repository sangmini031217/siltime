// 첫 화면 검색: 친구 코드 또는 이름. 이름은 이미 받아 온 모두의 서재 목록에서 찾습니다(서버에 묻지 않음). DOM 없음.
import { normalizeSeedId } from "./searchHistory.js";

const total = (u) => Number(u?.totalFocusSeconds) || 0;

/**
 * @returns {{kind:"code", seedId:string} | {kind:"names", users:Array} | {kind:"none"}}
 * 이름은 앞뒤 공백을 떼고 대소문자 없이 일부만 맞아도 찾습니다. 정확히 같은 이름이 먼저, 그다음 누적 시간이 많은 순, 최대 limit 명.
 */
export function findUsers(users, query, limit = 10) {
  const code = normalizeSeedId(query);
  if (code.startsWith("SEED-")) return { kind: "code", seedId: code };
  const q = String(query ?? "").trim().toLowerCase();
  if (!q) return { kind: "none" };
  const hits = (Array.isArray(users) ? users : [])
    .filter((u) => typeof u?.nickname === "string" && u.nickname.toLowerCase().includes(q))
    .sort((a, b) => (b.nickname.toLowerCase() === q) - (a.nickname.toLowerCase() === q) || total(b) - total(a))
    .slice(0, limit);
  return hits.length ? { kind: "names", users: hits } : { kind: "none" };
}
