import { describe, expect, it } from 'vitest';
import { parseConflicts, renderResolution, splitLines, type BlockResolution } from './conflictParser';

const sample = ['before', '<<<<<<< HEAD', 'current line', '=======', 'incoming line', '>>>>>>> topic', 'after', ''].join(
  '\n'
);

const pick = (choice: BlockResolution['choice'], manual = ''): Record<number, BlockResolution> => ({
  0: { choice, manual },
});

describe('parseConflicts', () => {
  it('splits a normal conflict and keeps the surrounding text', () => {
    const parsed = parseConflicts(sample, true);
    expect(parsed).not.toBeNull();
    const blocks = parsed?.segments.filter((segment) => segment.kind === 'conflict') ?? [];
    expect(blocks).toHaveLength(1);
    if (blocks[0]?.kind !== 'conflict') return;
    expect(blocks[0].block.current).toEqual(['current line']);
    expect(blocks[0].block.incoming).toEqual(['incoming line']);
    expect(parsed?.segments[0]).toEqual({ kind: 'text', lines: ['before'] });
    expect(parsed?.segments[2]).toEqual({ kind: 'text', lines: ['after'] });
  });

  it('swaps the sides when the replayed change is on the bottom', () => {
    const parsed = parseConflicts(sample, false);
    const block = parsed?.segments.find((segment) => segment.kind === 'conflict');
    if (block?.kind !== 'conflict') throw new Error('missing block');
    expect(block.block.current).toEqual(['incoming line']);
    expect(block.block.incoming).toEqual(['current line']);
  });

  it('reads a diff3 common ancestor and CRLF files', () => {
    const source = '<<<<<<< HEAD\r\nours\r\n||||||| parent\r\nbase\r\n=======\r\ntheirs\r\n>>>>>>> topic\r\n';
    const parsed = parseConflicts(source, true);
    const block = parsed?.segments.find((segment) => segment.kind === 'conflict');
    if (block?.kind !== 'conflict') throw new Error('missing block');
    expect(block.block.base).toEqual(['base']);
    expect(parsed?.newline).toBe('\r\n');
  });

  it('honours a custom conflict-marker-size and keeps shorter lookalikes as content', () => {
    const source = ['<<<<<<<<<< HEAD', 'ours', '=======', '==========', 'theirs', '>>>>>>>>>> topic', ''].join('\n');
    const parsed = parseConflicts(source, true);
    const block = parsed?.segments.find((segment) => segment.kind === 'conflict');
    if (block?.kind !== 'conflict') throw new Error('missing block');
    expect(block.block.current).toEqual(['ours', '=======']);
    expect(block.block.incoming).toEqual(['theirs']);
  });

  it('rejects nested or unfinished markers', () => {
    expect(parseConflicts('<<<<<<< HEAD\n<<<<<<< nested\n=======\nx\n>>>>>>> t\n', true)).toBeNull();
    expect(parseConflicts('<<<<<<< HEAD\nours\n', true)).toBeNull();
    expect(parseConflicts('no markers\n', true)).toBeNull();
  });
});

describe('renderResolution', () => {
  it('builds each choice and refuses an unset block', () => {
    const parsed = parseConflicts(sample, true);
    if (!parsed) throw new Error('parse');
    expect(renderResolution(parsed, {})).toBeNull();
    expect(renderResolution(parsed, pick('current'))).toBe('before\ncurrent line\nafter\n');
    expect(renderResolution(parsed, pick('incoming'))).toBe('before\nincoming line\nafter\n');
    expect(renderResolution(parsed, pick('both-current'))).toBe('before\ncurrent line\nincoming line\nafter\n');
    expect(renderResolution(parsed, pick('manual', 'hand edited\n'))).toBe('before\nhand edited\nafter\n');
  });

  it('drops an empty side without leaving a blank line behind', () => {
    const parsed = parseConflicts(['<<<<<<< HEAD', '=======', 'added', '>>>>>>> topic', 'after', ''].join('\n'), true);
    if (!parsed) throw new Error('parse');
    expect(renderResolution(parsed, pick('current'))).toBe('after\n');
    expect(renderResolution(parsed, pick('manual', ''))).toBe('after\n');
  });

  it('keeps a side that is a single blank line', () => {
    const parsed = parseConflicts(['top', '<<<<<<< HEAD', '', '=======', 'x', '>>>>>>> topic', ''].join('\n'), true);
    if (!parsed) throw new Error('parse');
    expect(renderResolution(parsed, pick('current'))).toBe('top\n\n');
  });

  it('keeps CRLF line endings in the rebuilt file', () => {
    const parsed = parseConflicts('a\r\n<<<<<<< HEAD\r\nb\r\n=======\r\nc\r\n>>>>>>> t\r\n', true);
    if (!parsed) throw new Error('parse');
    expect(renderResolution(parsed, pick('incoming'))).toBe('a\r\nc\r\n');
  });
});

describe('splitLines', () => {
  it('treats one trailing newline as the end of the last line', () => {
    expect(splitLines('')).toEqual([]);
    expect(splitLines('a\n')).toEqual(['a']);
    expect(splitLines('a\n\n')).toEqual(['a', '']);
    expect(splitLines('\n')).toEqual(['']);
  });
});
