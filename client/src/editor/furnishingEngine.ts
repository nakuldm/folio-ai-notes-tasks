import type {
  FurnishLineRequest,
  FurnishLineResponse,
  FurnishedBlockType,
} from '../../../shared/types';

export interface FurnishRecord {
  blockId: string;
  originalText: string;
  furnishedText: string;
  blockType: FurnishedBlockType;
  timestamp: number;
}

export interface FurnishingEngineCallbacks {
  furnishFn: (
    req: FurnishLineRequest,
    signal: AbortSignal
  ) => Promise<FurnishLineResponse>;
  /** Return current text of the block in the live editor, or null if deleted */
  getLiveBlockText: (blockId: string) => string | null;
  /** Apply the furnished text/blockType in a transaction-safe manner */
  applyFurnish: (
    blockId: string,
    expectedOriginalText: string,
    result: FurnishLineResponse
  ) => boolean;
  onPendingChange?: (pendingBlockIds: string[]) => void;
  onFurnished?: (record: FurnishRecord) => void;
  onError?: (blockId: string, message: string) => void;
}

export interface EnqueueLineInput {
  blockId: string;
  text: string;
  blockType: FurnishLineRequest['blockType'];
  noteTitle?: string;
  contextBefore?: string[];
  contextAfter?: string[];
  style?: FurnishLineRequest['style'];
  intelligentFormatting?: boolean;
}

/**
 * Decoupled, UI-independent AI Furnishing Engine.
 * Handles:
 * - Short debounce (300-500ms) after Enter
 * - Deduplication of already-processed or identical lines
 * - Concurrent independent lines (rapid Enter presses)
 * - Stale-response rejection when the user edits a block before AI returns
 * - Undo/restore history per block
 * - Graceful API failure preservation
 */
export class FurnishingEngine {
  private timers = new Map<string, ReturnType<typeof setTimeout>>();
  private controllers = new Map<string, AbortController>();
  private latestSeqByBlock = new Map<string, number>();
  private inFlightBlocks = new Set<string>();
  private processedTextByBlock = new Map<string, Set<string>>();
  private historyByBlock = new Map<string, FurnishRecord>();
  private lastFurnishedBlockId: string | null = null;
  private seqCounter = 0;

  constructor(
    private readonly callbacks: FurnishingEngineCallbacks,
    private debounceMs = 380
  ) {}

  setDebounceMs(ms: number): void {
    this.debounceMs = Math.max(200, Math.min(1500, ms));
  }

  getPendingBlockIds(): string[] {
    return Array.from(this.inFlightBlocks);
  }

  getRecord(blockId: string): FurnishRecord | undefined {
    return this.historyByBlock.get(blockId);
  }

  getLastRecord(): FurnishRecord | undefined {
    return this.lastFurnishedBlockId
      ? this.historyByBlock.get(this.lastFurnishedBlockId)
      : undefined;
  }

  clearRecord(blockId: string): void {
    const rec = this.historyByBlock.get(blockId);
    if (rec) {
      // Mark original text as processed so restoring it does not immediately re-furnish
      this.markProcessed(blockId, rec.originalText);
      this.historyByBlock.delete(blockId);
    }
    if (this.lastFurnishedBlockId === blockId) {
      this.lastFurnishedBlockId = null;
    }
  }

  /**
   * Schedule a completed line for AI furnishing after the user presses Enter.
   */
  enqueue(input: EnqueueLineInput): void {
    const trimmed = input.text.trim();
    if (trimmed.length < 3) return;

    // Prevent duplicate processing of the exact same text for this block
    const seen = this.processedTextByBlock.get(input.blockId);
    if (seen?.has(trimmed)) return;

    // Cancel any pending debounce timer or in-flight request for this SAME block
    // (other blocks remain unaffected so rapid Enter presses work concurrently)
    this.cancelBlock(input.blockId);

    const seq = ++this.seqCounter;
    this.latestSeqByBlock.set(input.blockId, seq);

    const timer = setTimeout(() => {
      this.timers.delete(input.blockId);
      void this.execute(input, trimmed, seq);
    }, this.debounceMs);

    this.timers.set(input.blockId, timer);
  }

  private async execute(
    input: EnqueueLineInput,
    snapshotText: string,
    seq: number
  ): Promise<void> {
    // Verify block wasn't modified during the debounce window
    const liveBefore = this.callbacks.getLiveBlockText(input.blockId);
    if (liveBefore === null || liveBefore.trim() !== snapshotText) {
      return;
    }

    const controller = new AbortController();
    this.controllers.set(input.blockId, controller);
    this.inFlightBlocks.add(input.blockId);
    this.emitPending();

    try {
      const response = await this.callbacks.furnishFn(
        {
          line: snapshotText,
          blockType: input.blockType,
          noteTitle: input.noteTitle,
          contextBefore: input.contextBefore,
          contextAfter: input.contextAfter,
          style: input.style,
          intelligentFormatting: input.intelligentFormatting,
        },
        controller.signal
      );

      // Discard if a newer request superseded this one
      if (this.latestSeqByBlock.get(input.blockId) !== seq) {
        return;
      }

      // Discard if user edited the block while request was in flight
      const liveAfter = this.callbacks.getLiveBlockText(input.blockId);
      if (liveAfter === null || liveAfter.trim() !== snapshotText) {
        return;
      }

      this.markProcessed(input.blockId, snapshotText);

      if (!response.changed || !response.furnishedText.trim()) {
        return;
      }

      const applied = this.callbacks.applyFurnish(
        input.blockId,
        snapshotText,
        response
      );

      if (applied) {
        const finalText = response.furnishedText.trim();
        this.markProcessed(input.blockId, finalText);
        const record: FurnishRecord = {
          blockId: input.blockId,
          originalText: snapshotText,
          furnishedText: finalText,
          blockType: response.blockType,
          timestamp: Date.now(),
        };
        this.historyByBlock.set(input.blockId, record);
        this.lastFurnishedBlockId = input.blockId;
        this.callbacks.onFurnished?.(record);
      }
    } catch (err) {
      if (controller.signal.aborted) return;
      const message =
        err instanceof Error ? err.message : 'AI furnishing failed.';
      this.callbacks.onError?.(input.blockId, message);
    } finally {
      if (this.controllers.get(input.blockId) === controller) {
        this.controllers.delete(input.blockId);
      }
      this.inFlightBlocks.delete(input.blockId);
      this.emitPending();
    }
  }

  cancelBlock(blockId: string): void {
    const timer = this.timers.get(blockId);
    if (timer) {
      clearTimeout(timer);
      this.timers.delete(blockId);
    }
    const controller = this.controllers.get(blockId);
    if (controller) {
      controller.abort();
      this.controllers.delete(blockId);
    }
    if (this.inFlightBlocks.delete(blockId)) {
      this.emitPending();
    }
  }

  reset(): void {
    for (const timer of this.timers.values()) clearTimeout(timer);
    for (const controller of this.controllers.values()) controller.abort();
    this.timers.clear();
    this.controllers.clear();
    this.latestSeqByBlock.clear();
    this.inFlightBlocks.clear();
    this.processedTextByBlock.clear();
    this.historyByBlock.clear();
    this.lastFurnishedBlockId = null;
    this.emitPending();
  }

  private markProcessed(blockId: string, text: string): void {
    let set = this.processedTextByBlock.get(blockId);
    if (!set) {
      set = new Set<string>();
      this.processedTextByBlock.set(blockId, set);
    }
    set.add(text);
  }

  private emitPending(): void {
    this.callbacks.onPendingChange?.(Array.from(this.inFlightBlocks));
  }
}
