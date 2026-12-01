// 첫 화면 고르기와 체험 글 붙이기. DOM 없음.
import { mergeText } from "./bookWriting.js";

/** 친구 링크면 그 서재(편집기 없음), 아니면 내 서재 + 편집기(개발자 모드는 샘플 서재), 연결 안 했으면 체험 쓰기. */
export function entryView({ hasLink, seedParam, dev }) {
  if (seedParam) return "library";
  if (dev) return "sample-home";
  return hasLink ? "home" : "trial";
}

/** 웹을 처음 열 때: 친구 코드(?seed=)가 있으면 그 사람 서재, 아니면 늘 첫 화면(검색·순위). 내 책은 "내 책 열기"로. */
export function firstScreen({ seedParam }) {
  return seedParam ? "library" : "landing";
}

/** 체험 글을 오늘 면 뒤에 붙입니다(덮지 않음). */
export function attachTrial(todayBody, trial) {
  if (!trial?.trim()) return todayBody;
  return todayBody ? mergeText(todayBody, trial) : trial;
}

/**
 * 연결한 쓰기 화면에서 남은 체험 글을 어떻게 할지.
 * "none" 체험 글 없음 · "done" 이미 오늘 면 끝에 들어 있음(지난번 저장은 됐는데 지우지 못함) · "too-long" 붙이면 max 자를 넘음 · "ask" 붙일지 묻기
 */
export function trialStep(draft, todayBody, max) {
  if (typeof draft !== "string" || !draft.trim()) return "none";
  const next = attachTrial(todayBody, draft);
  if (next === todayBody) return "done";
  return next.length > max ? "too-long" : "ask";
}
