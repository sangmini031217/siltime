/**
 * QR 연결: 웹이 연결 요청을 열고 QR 을 보여 준 뒤, 앱이 허락할 때까지 2초마다 묻습니다.
 * 서버·화면·기다리기를 밖에서 받아 테스트에서 가짜로 바꿀 수 있습니다.
 */
export const PAIR_POLL_MS = 2000;

/** 앱(또는 아이폰 카메라)이 읽는 주소. 앱의 WebLinkPair 와 같은 모양이어야 합니다. */
export const pairUrl = (id) => `siltime://weblink?pair=${id}`;

/**
 * @returns {Promise<{seedId:string, webKey:string} | {error:"network"|"expired"|"too_many"|"stopped"}>}
 */
export async function runPairing({ open, claim, show, wait, alive }) {
  const opened = await open();
  if (!opened.ok || !opened.data?.id) return { error: "network" };
  const { id, poll, expiresIn } = opened.data;
  await show(pairUrl(id), expiresIn);
  for (let waited = 0; ; waited += PAIR_POLL_MS) {
    await wait(PAIR_POLL_MS);
    if (!alive()) return { error: "stopped" };
    // 서버 시계를 믿되, 서버에 닿지 못해도 정해진 시간이 지나면 멈춥니다.
    if (waited >= expiresIn * 1000) return { error: "expired" };
    const r = await claim(id, poll);
    if (r.ok && r.data?.status === "linked") return { seedId: r.data.seedId, webKey: r.data.webKey };
    if (r.status === 409) return { error: "too_many" };
    if (r.status >= 400) return { error: "expired" };
    // 아직 허락 전(waiting)이거나 잠깐 끊긴 것(status 0)이면 다시 묻습니다.
  }
}
