// 웹 쓰기 화면의 서식 규칙. DOM 없음. 인덱스는 textarea selectionStart 와 같은 UTF-16 단위.
const MARKERS = [["## ", "h2"], ["# ", "h1"], ["- ", "bullet"], ["[ ] ", "todo"], ["[x] ", "done"]];

export function lineKind(line) {
  line = line.replace(/\r$/, ""); // CRLF 한 겹은 줄 내용이 아님
  for (const [marker, kind] of MARKERS) {
    if (line.startsWith(marker)) return { kind, marker, rest: line.slice(marker.length) };
  }
  return { kind: "text", marker: "", rest: line };
}

export function continueOnEnter(text, caret) {
  const start = text.lastIndexOf("\n", caret - 1) + 1;
  const nl = text.indexOf("\n", caret);
  const end = nl < 0 ? text.length : nl;
  if (caret !== end) return null;
  const { kind, marker, rest } = lineKind(text.slice(start, end));
  if (kind !== "bullet" && kind !== "todo" && kind !== "done") return null;
  if (rest === "") return { text: text.slice(0, start) + text.slice(end), caret: start };
  const next = kind === "bullet" ? "- " : "[ ] ";
  return { text: text.slice(0, end) + "\n" + next + text.slice(end), caret: end + 1 + next.length };
}

export function toggleTodo(text, lineIndex) {
  const lines = text.split("\n");
  const { kind, rest } = lineKind(lines[lineIndex] ?? "");
  if (kind !== "todo" && kind !== "done") return text;
  lines[lineIndex] = (kind === "todo" ? "[x] " : "[ ] ") + rest;
  return lines.join("\n");
}
