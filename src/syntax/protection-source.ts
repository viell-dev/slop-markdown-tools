import type { Heading, Nodes } from "mdast";
import { lineBounds, lineBreakMatcher, lineStart as startOfLine, nextTabStop } from "./source.js";
export type ProtectionSource = ReturnType<typeof protectionSource>;
/** A place in the source, as a node's position gives it. */
export type Point = NonNullable<Nodes["position"]>["start"];
export const leaves = new Set<Nodes["type"]>(["paragraph", "heading", "table", "code", "html"]);

/** Whether a primary heading has a physical underline after its inline title. */
export function isSetextHeading(node: Nodes): node is Heading {
  return (
    node.type === "heading" &&
    node.position !== undefined &&
    node.position.end.line > (node.children.at(-1)?.position?.end.line ?? node.position.start.line)
  );
}

/**
 * A copy of `node` whose position runs from offset `start` to offset `end`,
 * with new point objects that keep the lines and columns of `node`'s own.
 */
export function withOffsets(node: Nodes, start: number, end: number): Nodes {
  const position = node.position!;
  return {
    ...node,
    position: {
      start: { ...position.start, offset: start },
      end: { ...position.end, offset: end },
    },
  };
}

/** Source-coordinate helpers shared by the renderer collectors; no parsing or tree copies. */
export function protectionSource(source: string) {
  /** The column of the first character from `offset` on, after spaces and tabs. */
  const columnAt = (offset: number) => {
    let column = 0;
    for (let at = startOfLine(source, offset); at < source.length; at++) {
      const character = source[at];
      if (at >= offset && character !== " " && character !== "\t") break;
      column = character === "\t" ? nextTabStop(column) : column + 1;
    }
    return column;
  };
  /** Where a paragraph's or an underlined heading's text starts. */
  const textStart = (node: Nodes): number | undefined => {
    const start = node.position?.start.offset;
    if (start === undefined || node.position?.end.offset === undefined) return undefined;
    if (node.type === "paragraph") return start;
    // An underlined heading below link reference definitions starts at them.
    if (isSetextHeading(node)) return node.children[0]?.position?.start.offset ?? start;
    return undefined;
  };
  /** Where the line holding `offset` starts. */
  const lineStart = (offset: number) => startOfLine(source, offset);
  /** A copy of `node` that starts at `start` and ends at `end`. */
  const stretch = (node: Nodes, start: Point, end: Point = node.position!.end): Nodes =>
    start.offset === node.position!.start.offset && end === node.position!.end
      ? node
      : { ...node, position: { start, end } };
  /** The start of the line holding `node`'s start. */
  const lineOf = (node: Nodes): Point => {
    const start = node.position!.start;
    const offset = lineStart(start.offset!);
    return offset === start.offset ? start : { line: start.line, column: 1, offset };
  };
  /** The offsets where the line holding `offset` starts and ends. */
  const lineAround = (offset: number): [number, number] => lineBounds(source, offset, offset);
  /** Where the blank space and block quote markers at the start of `from` to `to` end. */
  const prefixEnd = (from: number, to: number) => {
    let at = from;
    while (at < to && (source[at] === " " || source[at] === "\t" || source[at] === ">")) at++;
    return at;
  };
  /** Where each line from `start` to `end` after the first starts and ends. */
  const laterLines = (start: number, end: number): [number, number][] => {
    const found: [number, number][] = [];
    const breaks = lineBreakMatcher();
    breaks.lastIndex = start;
    for (let at = breaks.exec(source); at && at.index < end; at = breaks.exec(source)) {
      const from = at.index + at[0].length;
      found.push([from, Math.min(lineAround(from)[1], end)]);
    }
    return found;
  };
  /** A copy of `node` from the line break before `from` to `to`. */
  const breakBefore = (node: Nodes, from: number, to: number): Nodes =>
    withOffsets(node, from - 1, to);
  /** `first` to `last` as one block, from the start of its first line to the end of its last. */
  const wholeLines = (first: Nodes, last = first): Nodes => {
    const start = first.position!.start;
    const end = last.position!.end;
    return {
      ...first,
      position: {
        start: { ...start, offset: lineAround(start.offset!)[0], column: 1 },
        end: { ...end, offset: lineAround(end.offset!)[1] },
      },
    };
  };

  return {
    columnAt,
    isSetextHeading,
    textStart,
    lineStart,
    stretch,
    lineOf,
    lineAround,
    prefixEnd,
    laterLines,
    breakBefore,
    wholeLines,
  };
}
