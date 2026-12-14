import { describe, expect, it, vi } from 'vitest';
import type {
  FurnishLineRequest,
  FurnishLineResponse,
} from '../../../shared/types';
import { FurnishingEngine } from '../editor/furnishingEngine';

describe('FurnishingEngine (Real-Time AI Note Furnishing)', () => {
  it('debounces Enter-completed lines, furnishes cleanly, and tracks restore history', async () => {
    vi.useFakeTimers();

    const doc = new Map<string, string>([
      ['blk_1', 'had meeting with team today discussed deadline'],
    ]);
    const furnishedRecords: string[] = [];

    const furnishFn = vi.fn(
      async (req: FurnishLineRequest): Promise<FurnishLineResponse> => ({
        changed: true,
        furnishedText:
          'Had a meeting with the team today and discussed the deadline.',
        blockType: 'paragraph',
      })
    );

    const engine = new FurnishingEngine(
      {
        furnishFn,
        getLiveBlockText: (id) => doc.get(id) ?? null,
        applyFurnish: (id, expected, res) => {
          if (doc.get(id) !== expected) return false;
          doc.set(id, res.furnishedText);
          return true;
        },
        onFurnished: (rec) => furnishedRecords.push(rec.blockId),
      },
      350
    );

    engine.enqueue({
      blockId: 'blk_1',
      text: doc.get('blk_1')!,
      blockType: 'paragraph',
      noteTitle: 'Standup',
      contextBefore: ['Agenda'],
    });

    // Not called before debounce
    vi.advanceTimersByTime(250);
    expect(furnishFn).not.toHaveBeenCalled();

    // Fires after debounce
    await vi.advanceTimersByTimeAsync(150);
    expect(furnishFn).toHaveBeenCalledTimes(1);
    expect(doc.get('blk_1')).toBe(
      'Had a meeting with the team today and discussed the deadline.'
    );
    expect(furnishedRecords).toEqual(['blk_1']);
    expect(engine.getLastRecord()?.originalText).toBe(
      'had meeting with team today discussed deadline'
    );

    // Duplicate re-enqueue of the already-furnished line should be skipped
    engine.enqueue({
      blockId: 'blk_1',
      text: doc.get('blk_1')!,
      blockType: 'paragraph',
    });
    await vi.advanceTimersByTimeAsync(500);
    expect(furnishFn).toHaveBeenCalledTimes(1);

    vi.useRealTimers();
  });

  it('handles rapid consecutive Enter presses on multiple lines concurrently', async () => {
    vi.useFakeTimers();

    const doc = new Map<string, string>([
      ['blk_1', 'first messy line'],
      ['blk_2', 'second messy line'],
      ['blk_3', 'third messy line'],
    ]);

    const furnishFn = vi.fn(
      async (req: FurnishLineRequest): Promise<FurnishLineResponse> => ({
        changed: true,
        furnishedText: `Polished: ${req.line}`,
        blockType: 'paragraph',
      })
    );

    const engine = new FurnishingEngine(
      {
        furnishFn,
        getLiveBlockText: (id) => doc.get(id) ?? null,
        applyFurnish: (id, expected, res) => {
          if (doc.get(id) !== expected) return false;
          doc.set(id, res.furnishedText);
          return true;
        },
      },
      300
    );

    engine.enqueue({ blockId: 'blk_1', text: 'first messy line', blockType: 'paragraph' });
    vi.advanceTimersByTime(50);
    engine.enqueue({ blockId: 'blk_2', text: 'second messy line', blockType: 'paragraph' });
    vi.advanceTimersByTime(50);
    engine.enqueue({ blockId: 'blk_3', text: 'third messy line', blockType: 'paragraph' });

    await vi.advanceTimersByTimeAsync(400);

    expect(furnishFn).toHaveBeenCalledTimes(3);
    expect(doc.get('blk_1')).toBe('Polished: first messy line');
    expect(doc.get('blk_2')).toBe('Polished: second messy line');
    expect(doc.get('blk_3')).toBe('Polished: third messy line');

    vi.useRealTimers();
  });

  it('discards stale AI responses if the user edited the line while in flight', async () => {
    vi.useFakeTimers();

    const doc = new Map<string, string>([['blk_1', 'initial rough text']]);
    let resolveAi!: (res: FurnishLineResponse) => void;

    const furnishFn = vi.fn(
      () =>
        new Promise<FurnishLineResponse>((resolve) => {
          resolveAi = resolve;
        })
    );

    const applySpy = vi.fn(() => true);

    const engine = new FurnishingEngine(
      {
        furnishFn,
        getLiveBlockText: (id) => doc.get(id) ?? null,
        applyFurnish: applySpy,
      },
      300
    );

    engine.enqueue({
      blockId: 'blk_1',
      text: 'initial rough text',
      blockType: 'paragraph',
    });

    await vi.advanceTimersByTimeAsync(350);
    expect(furnishFn).toHaveBeenCalledTimes(1);

    // User edits blk_1 before AI responds
    doc.set('blk_1', 'user manually rewrote this line');

    resolveAi({
      changed: true,
      furnishedText: 'Stale AI rewrite',
      blockType: 'paragraph',
    });
    await Promise.resolve();
    await Promise.resolve();

    expect(applySpy).not.toHaveBeenCalled();
    expect(doc.get('blk_1')).toBe('user manually rewrote this line');

    vi.useRealTimers();
  });

  it('preserves original text and reports error gracefully when API fails', async () => {
    vi.useFakeTimers();

    const doc = new Map<string, string>([['blk_1', 'keep this safe']]);
    const errors: string[] = [];

    const engine = new FurnishingEngine(
      {
        furnishFn: async () => {
          throw new Error('NVIDIA NIM unavailable');
        },
        getLiveBlockText: (id) => doc.get(id) ?? null,
        applyFurnish: () => true,
        onError: (_id, msg) => errors.push(msg),
      },
      300
    );

    engine.enqueue({
      blockId: 'blk_1',
      text: 'keep this safe',
      blockType: 'paragraph',
    });

    await vi.advanceTimersByTimeAsync(350);

    expect(doc.get('blk_1')).toBe('keep this safe');
    expect(errors).toEqual(['NVIDIA NIM unavailable']);
    expect(engine.getPendingBlockIds()).toEqual([]);

    vi.useRealTimers();
  });
});
