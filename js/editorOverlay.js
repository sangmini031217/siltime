// 입력칸 뒤 겹쳐 그리기. 글자는 하나도 바꾸지 않고 줄 종류만 class 로 칠합니다(글자 폭이 바뀌면 커서가 어긋남).
import { lineKind } from "./writingFormat.js";

export function render(mirrorEl, text) {
  const nodes = [];
  text.split("\n").forEach((line, i) => {
    if (i) nodes.push("\n");
    const { kind, marker } = lineKind(line);
    const span = document.createElement("span");
    span.className = `ink-${kind}`;
    if (marker) {
      const mark = document.createElement("span");
      mark.className = "ink-mark";
      mark.textContent = marker;
      span.append(mark);
    }
    span.append(line.slice(marker.length));
    nodes.push(span);
  });
  nodes.push(" "); // 끝 줄바꿈 뒤 빈 줄도 높이를 갖게 해 입력칸과 높이를 맞춥니다
  mirrorEl.replaceChildren(...nodes);
}
