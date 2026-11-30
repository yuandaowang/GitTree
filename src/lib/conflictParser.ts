export interface ConflictBlock {
  id: number;
  current: string;
  incoming: string;
  base: string | null;
}

export type ConflictSegment =
  | { kind: 'text'; text: string }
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

const START = /^<{7}(?:\s|$)/;
const BASE = /^\|{7}(?:\s|$)/;
const MID = /^={7}(?:\s|$)/;
const END = /^>{7}(?:\s|$)/;

/** Parse Git conflict markers. Returns null when the markers are incomplete or nested. */
export function parseConflicts(source: string, currentOnTop: boolean): ParsedConflicts | null {
  const newline: '\n' | '\r\n' = source.includes('\r\n') ? '\r\n' : '\n';
  const trailingNewline = source.endsWith('\n');
  const lines = source.split(/\r?\n/);
  if (trailingNewline && lines[lines.length - 1] === '') lines.pop();

  const segments: ConflictSegment[] = [];
  let text: string[] = [];
  let index = 0;
  let nextId = 0;

  const flush = () => {
    if (text.length === 0) return;
    segments.push({ kind: 'text', text: text.join(newline) });
    text = [];
  };

  while (index < lines.length) {
    if (!START.test(lines[index])) {
      text.push(lines[index]);
      index += 1;
      continue;
    }

    flush();
    index += 1;
    const top: string[] = [];
    let base: string[] | null = null;
    const bottom: string[] = [];
    let sawMiddle = false;
    let closed = false;

    while (index < lines.length) {
      const line = lines[index];
      if (START.test(line)) return null;
      if (BASE.test(line)) {
        if (base || sawMiddle) return null;
        base = [];
        index += 1;
        continue;
      }
      if (MID.test(line)) {
        if (sawMiddle) return null;
        sawMiddle = true;
        index += 1;
        continue;
      }
      if (END.test(line)) {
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
    const topText = top.join(newline);
    const bottomText = bottom.join(newline);
    segments.push({
      kind: 'conflict',
      block: {
        id: nextId,
        current: currentOnTop ? topText : bottomText,
        incoming: currentOnTop ? bottomText : topText,
        base: base ? base.join(newline) : null,
      },
    });
    nextId += 1;
  }

  flush();
  if (!segments.some((segment) => segment.kind === 'conflict')) return null;
  return { newline, trailingNewline, segments };
}

function joinSides(first: string, second: string, newline: string): string {
  if (!first) return second;
  if (!second) return first;
  return `${first}${newline}${second}`;
}

/** Rebuild the file from resolved blocks. Returns null while any block is still unset. */
export function renderResolution(
  parsed: ParsedConflicts,
  choices: Record<number, BlockResolution>
): string | null {
  const parts: string[] = [];
  for (const segment of parsed.segments) {
    if (segment.kind === 'text') {
      parts.push(segment.text);
      continue;
    }
    const choice = choices[segment.block.id];
    if (!choice || choice.choice === 'unset') return null;
    const { current, incoming } = segment.block;
    switch (choice.choice) {
      case 'current':
        parts.push(current);
        break;
      case 'incoming':
        parts.push(incoming);
        break;
      case 'both-current':
        parts.push(joinSides(current, incoming, parsed.newline));
        break;
      case 'both-incoming':
        parts.push(joinSides(incoming, current, parsed.newline));
        break;
      case 'manual':
        parts.push(choice.manual);
        break;
      default:
        return null;
    }
  }
  let text = parts.join(parsed.newline);
  if (parsed.trailingNewline && !text.endsWith('\n')) text += parsed.newline;
  return text;
}
