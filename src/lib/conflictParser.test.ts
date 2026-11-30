import { describe, expect, it } from 'vitest';
import { parseConflicts, renderResolution, type BlockResolution } from './conflictParser';

const sample = ['before', '<<<<<<< HEAD', 'current line', '=======', 'incoming line', '>>>>>>> topic', 'after', ''].join(
  '\n'
);

describe('parseConflicts', () => {
  it('splits a normal conflict and keeps the surrounding text', () => {
    const parsed = parseConflicts(sample, true);
    expect(parsed).not.toBeNull();
    const blocks = parsed?.segments.filter((segment) => segment.kind === 'conflict') ?? [];
    expect(blocks).toHaveLength(1);
    if (blocks[0]?.kind !== 'conflict') return;
    expect(blocks[0].block.current).toBe('current line');
    expect(blocks[0].block.incoming).toBe('incoming line');
    expect(parsed?.segments[0]).toEqual({ kind: 'text', text: 'before' });
    expect(parsed?.segments[2]).toEqual({ kind: 'text', text: 'after' });
  });

  it('swaps the sides when the replayed change is on the bottom', () => {
    const parsed = parseConflicts(sample, false);
    const block = parsed?.segments.find((segment) => segment.kind === 'conflict');
    if (block?.kind !== 'conflict') throw new Error('missing block');
    expect(block.block.current).toBe('incoming line');
    expect(block.block.incoming).toBe('current line');
  });

  it('reads a diff3 common ancestor and CRLF files', () => {
    const source = '<<<<<<< HEAD\r\nours\r\n||||||| parent\r\nbase\r\n=======\r\ntheirs\r\n>>>>>>> topic\r\n';
    const parsed = parseConflicts(source, true);
    const block = parsed?.segments.find((segment) => segment.kind === 'conflict');
    if (block?.kind !== 'conflict') throw new Error('missing block');
    expect(block.block.base).toBe('base');
    expect(parsed?.newline).toBe('\r\n');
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
    const choice = (choice: BlockResolution['choice'], manual = ''): Record<number, BlockResolution> => ({
      0: { choice, manual },
    });
    expect(renderResolution(parsed, choice('current'))).toBe('before\ncurrent line\nafter\n');
    expect(renderResolution(parsed, choice('incoming'))).toBe('before\nincoming line\nafter\n');
    expect(renderResolution(parsed, choice('both-current'))).toBe(
      'before\ncurrent line\nincoming line\nafter\n'
    );
    expect(renderResolution(parsed, choice('manual', 'hand edited'))).toBe('before\nhand edited\nafter\n');
  });
});
