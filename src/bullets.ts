/**
 * Bullet editing for the brain dump's plain-text pages.
 * Each helper takes the text and the selection, and returns the new text and where the caret goes.
 */

export const BULLET = "• ";

type Edit = { value: string; start: number; end: number };

const lineStartAt = (value: string, pos: number) => value.lastIndexOf("\n", pos - 1) + 1;
const lineEndAt = (value: string, pos: number) => {
  const i = value.indexOf("\n", pos);
  return i === -1 ? value.length : i;
};

/** Leading spaces and whether the line is a bullet. */
function parse(line: string) {
  const m = line.match(/^(\s*)• /);
  return { indent: m ? m[1] : (line.match(/^\s*/)?.[0] ?? ""), isBullet: Boolean(m) };
}

/** Turns "- " or "* " typed at the start of a line into a bullet. Returns null when there's nothing to change. */
export function autoBullet(value: string, caret: number): Edit | null {
  const start = lineStartAt(value, caret);
  const m = value.slice(start, caret).match(/^(\s*)[-*] $/);
  if (!m) return null;
  const next = value.slice(0, start) + m[1] + BULLET + value.slice(caret);
  const pos = start + m[1].length + BULLET.length;
  return { value: next, start: pos, end: pos };
}

/** Return on a bullet starts the next bullet; Return on an empty bullet ends the list. */
export function continueBullet(value: string, start: number, end: number): Edit | null {
  if (start !== end) return null;
  const ls = lineStartAt(value, start);
  const le = lineEndAt(value, start);
  const line = value.slice(ls, le);
  const { indent, isBullet } = parse(line);
  if (!isBullet) return null;
  if (line.trim() === "•") {
    const next = value.slice(0, ls) + value.slice(le);
    return { value: next, start: ls, end: ls };
  }
  const insert = "\n" + indent + BULLET;
  const pos = start + insert.length;
  return { value: value.slice(0, start) + insert + value.slice(start), start: pos, end: pos };
}

/** Tab nests the bullets in the selection by two spaces; Shift+Tab un-nests them. */
export function indentBullets(value: string, start: number, end: number, outdent: boolean): Edit | null {
  const ls = lineStartAt(value, start);
  const le = lineEndAt(value, end);
  const lines = value.slice(ls, le).split("\n");
  if (!lines.some((l) => parse(l).isBullet)) return null;
  let firstShift = 0;
  let total = 0;
  const changed = lines.map((l, i) => {
    if (!parse(l).isBullet) return l;
    const shift = outdent ? -Math.min(2, parse(l).indent.length) : 2;
    if (i === 0) firstShift = shift;
    total += shift;
    return shift >= 0 ? "  ".slice(0, shift) + l : l.slice(-shift);
  });
  const next = value.slice(0, ls) + changed.join("\n") + value.slice(le);
  return { value: next, start: Math.max(ls, start + firstShift), end: end + total };
}

/** The • button: bullets every line in the selection, or removes them if they're all bullets already. */
export function toggleBullets(value: string, start: number, end: number): Edit {
  const ls = lineStartAt(value, start);
  const le = lineEndAt(value, end);
  const lines = value.slice(ls, le).split("\n");
  const allBullets =
    lines.some((l) => parse(l).isBullet) && lines.every((l) => parse(l).isBullet || l.trim() === "");
  let firstShift = 0;
  let total = 0;
  const changed = lines.map((l, i) => {
    const { indent, isBullet } = parse(l);
    let out = l;
    if (allBullets && isBullet) out = indent + l.slice(indent.length + BULLET.length);
    if (!allBullets && !isBullet && (l.trim() !== "" || lines.length === 1)) out = indent + BULLET + l.slice(indent.length);
    const shift = out.length - l.length;
    if (i === 0) firstShift = shift;
    total += shift;
    return out;
  });
  const next = value.slice(0, ls) + changed.join("\n") + value.slice(le);
  return { value: next, start: Math.max(ls, start + firstShift), end: Math.max(ls, end + total) };
}
