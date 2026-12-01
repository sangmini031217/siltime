// 표지 받아 오기: 성공한 표지만 메모리 캐시, 같은 seed 는 한 번만, 동시에 concurrency 개까지, 보일 때부터.
import { coverInfo } from "./coverRules.js";

/** shared 를 같이 넘긴 저장소끼리는 같은 seed 를 한 번만 받습니다(캐시·진행 중 요청을 나눔). */
export function createCoverStore({ fetchTree, concurrency = 4, shared = { cache: new Map(), pending: new Map() } }) {
  const { cache, pending } = shared;
  const queue = [];
  let active = 0;

  const pump = () => {
    while (active < concurrency && queue.length) {
      const job = queue.shift();
      active += 1;
      job().finally(() => { active -= 1; pump(); });
    }
  };

  function get(seedId) {
    if (cache.has(seedId)) return Promise.resolve(cache.get(seedId));
    if (pending.has(seedId)) return pending.get(seedId);
    let resolve;
    const promise = new Promise((r) => { resolve = r; });
    pending.set(seedId, promise);
    queue.push(async () => {
      let info = null;
      try {
        const tree = await fetchTree(seedId);
        info = tree ? coverInfo(tree) : null;
      } catch {
        info = null;
      }
      if (info) cache.set(seedId, info);
      pending.delete(seedId);
      resolve(info);
    });
    pump();
    return promise;
  }

  const observer = typeof IntersectionObserver === "function"
    ? new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        observer.unobserve(entry.target);
        entry.target.__coverLoad?.();
      }
    }, { rootMargin: "200px" })
    : null;

  /** 요소가 보이면 get 하고, 응답 때 요소가 아직 같은 seed 면 onInfo(info|null). */
  function observe(element, seedId, onInfo) {
    element.dataset.coverSeed = seedId;
    element.__coverLoad = () => get(seedId).then((info) => { if (isCurrent(element, seedId)) onInfo(info); });
    if (observer) observer.observe(element);
    else element.__coverLoad();
  }

  /** 다시 그리기 전에: 지금 지켜보는 요소를 모두 놓는다(캐시는 남김). */
  function disconnect() {
    observer?.disconnect();
  }

  return { get, observe, disconnect };
}

export const isCurrent = (element, seedId) => element.dataset.coverSeed === seedId;
