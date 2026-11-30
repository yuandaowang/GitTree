export interface ConflictBlock {
  /** Sequential from 0, so it doubles as the block's position in the file. */
  id: number;
  current: string[];
  incoming: string[];
  base: string[] | null;
}

export type ConflictSegment =
  | { kind: 'text'; lines: string[] }
  | { kind: 'conflict'; block: ConflictBlock };

export interface ParsedConflicts {
  newline: '\n' | '\r\n';
  trailingNewline: boolean;
  segments: ConflictSegment[];
}

export type BlockChoice = 'unset' | 'current' | 'incoming' | 'both-current' | 'both-incoming' | 'manual';

export interface BlockResolution {
  choice: BlockChoice;
  manual: string;
}

const START = /^(<{7,})(?:\s|$)/;

function markerTest(char: string, size: number): RegExp {
  return new RegExp(`^\\${char}{${size}}(?:\\s|$)`);
}

/** Split text into lines, ignoring one trailing newline so `"a\n"` is a single line. */
export function splitLines(text: string): string[] {
  if (text === '') return [];
  const lines = text.split(/\r?\n/);
  if (lines.length > 1 && lines[lines.length - 1] === '') lines.pop();
  return lines;
}

/**
 * Parse Git conflict markers, including diff3 ancestors and a custom `conflict-marker-size`.
 * Returns null when the markers are incomplete or nested.
 */
export function parseConflicts(source: string, currentOnTop: boolean): ParsedConflicts | null {
  const newline: '\n' | '\r\n' = source.includes('\r\n') ? '\r\n' : '\n';
  const trailingNewline = source.endsWith('\n');
  const lines = splitLines(source);

  const segments: ConflictSegment[] = [];
  let text: string[] = [];
  let index = 0;
  let nextId = 0;

  const flush = () => {
    if (text.length === 0) return;
    segments.push({ kind: 'text', lines: text });
    text = [];
  };

  while (index < lines.length) {
    const start = START.exec(lines[index]);
    if (!start) {
      text.push(lines[index]);
      index += 1;
      continue;
    }

    const size = start[1].length;
    const nestedStart = markerTest('<', size);
    const baseMarker = markerTest('|', size);
    const midMarker = markerTest('=', size);
    const endMarker = markerTest('>', size);

    flush();
    index += 1;
    const top: string[] = [];
    let base: string[] | null = null;
    const bottom: string[] = [];
    let sawMiddle = false;
    let closed = false;

    while (index < lines.length) {
      const line = lines[index];
      if (nestedStart.test(line)) return null;
      if (baseMarker.test(line)) {
        if (base || sawMiddle) return null;
        base = [];
        index += 1;
        continue;
      }
      if (midMarker.test(line)) {
        if (sawMiddle) return null;
        sawMiddle = true;
        index += 1;
        continue;
      }
      if (endMarker.test(line)) {
        if (!sawMiddle) return null;
        closed = true;
        index += 1;
        break;
      }
      if (!sawMiddle) {
        if (base) base.push(line);
        else top.push(line);
      } else {
        bottom.push(line);
      }
      index += 1;
    }

    if (!closed) return null;
    segments.push({
      kind: 'conflict',
      block: {
        id: nextId,
        current: currentOnTop ? top : bottom,
        incoming: currentOnTop ? bottom : top,
        base,
      },
    });
    nextId += 1;
  }

  flush();
  if (!segments.some((segment) => segment.kind === 'conflict')) return null;
  return { newline, trailingNewline, segments };
}

/** Rebuild the file from resolved blocks. Returns null while any block is still unset. */
export function renderResolution(
  parsed: ParsedConflicts,
  choices: Record<number, BlockResolution>
): string | null {
  const lines: string[] = [];
  for (const segment of parsed.segments) {
    if (segment.kind === 'text') {
      lines.push(...segment.lines);
      continue;
    }
    const choice = choices[segment.block.id];
    if (!choice || choice.choice === 'unset') return null;
    const { current, incoming } = segment.block;
    switch (choice.choice) {
      case 'current':
        lines.push(...current);
        break;
      case 'incoming':
        lines.push(...incoming);
        break;
      case 'both-current':
        lines.push(...current, ...incoming);
        break;
      case 'both-incoming':
        lines.push(...incoming, ...current);
        break;
      case 'manual':
        lines.push(...splitLines(choice.manual));
        break;
      default:
        return null;
    }
  }
  if (lines.length === 0) return '';
  const text = lines.join(parsed.newline);
  return parsed.trailingNewline ? text + parsed.newline : text;
}
