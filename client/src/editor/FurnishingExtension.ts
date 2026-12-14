import { type Editor, Extension } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import type {
  FurnishLineRequest,
  FurnishLineResponse,
} from '../../../shared/types';

export const FurnishingDecorationKey = new PluginKey('folioFurnishingDeco');

interface FurnishingPluginState {
  pendingIds: Set<string>;
  justAppliedId: string | null;
}

export interface BlockMatch {
  pos: number;
  node: PMNode;
  blockId: string;
  text: string;
  blockType: FurnishLineRequest['blockType'];
}

function classifyNodeType(node: PMNode): FurnishLineRequest['blockType'] {
  if (node.type.name === 'heading') return 'heading';
  if (node.type.name === 'listItem') return 'listItem';
  if (node.type.name === 'taskItem') return 'taskItem';
  return 'paragraph';
}

/**
 * Find a block node in the current ProseMirror document by its stable `blockId`.
 */
export function findBlockById(doc: PMNode, blockId: string): BlockMatch | null {
  let found: BlockMatch | null = null;
  doc.descendants((node, pos) => {
    if (found) return false;
    if (node.attrs?.blockId === blockId) {
      found = {
        pos,
        node,
        blockId,
        text: node.textContent,
        blockType: classifyNodeType(node),
      };
      return false;
    }
    return true;
  });
  return found;
}

/**
 * Extract compact surrounding context lines (up to 3 before, 2 after) for a block.
 */
export function extractBlockContext(
  doc: PMNode,
  targetBlockId: string
): { contextBefore: string[]; contextAfter: string[] } {
  const blocks: Array<{ id: string; text: string }> = [];
  doc.descendants((node) => {
    if (
      (node.type.name === 'paragraph' || node.type.name === 'heading') &&
      node.attrs?.blockId
    ) {
      const txt = node.textContent.trim();
      if (txt || node.attrs.blockId === targetBlockId) {
        blocks.push({ id: node.attrs.blockId as string, text: txt });
      }
    }
  });

  const idx = blocks.findIndex((b) => b.id === targetBlockId);
  if (idx === -1) return { contextBefore: [], contextAfter: [] };

  const contextBefore = blocks
    .slice(Math.max(0, idx - 3), idx)
    .map((b) => b.text)
    .filter(Boolean);
  const contextAfter = blocks
    .slice(idx + 1, idx + 3)
    .map((b) => b.text)
    .filter(Boolean);

  return { contextBefore, contextAfter };
}

/**
 * Transaction-safe replacement of a block's text and optional intelligent
 * formatting (headings, lists, checklists) without disturbing the user's
 * active cursor position or breaking undo history.
 */
export function applyFurnishedBlock(
  editor: Editor,
  blockId: string,
  expectedOriginalText: string,
  response: FurnishLineResponse
): boolean {
  const { state, view } = editor;
  const match = findBlockById(state.doc, blockId);
  if (!match) return false;

  // Stale guard: ensure the user hasn't edited this block since snapshot
  if (match.text.trim() !== expectedOriginalText.trim()) {
    return false;
  }

  const schema = state.schema;
  const newText = response.furnishedText.trim();
  if (!newText) return false;

  const tr = state.tr;
  const { node, pos } = match;
  const isTopLevelParagraph =
    node.type.name === 'paragraph' && state.doc.resolve(pos).depth === 0;

  if (isTopLevelParagraph && response.blockType.startsWith('heading')) {
    const level =
      response.blockType === 'heading1'
        ? 1
        : response.blockType === 'heading3'
          ? 3
          : 2;
    const headingNode = schema.nodes.heading.create(
      { level, blockId },
      schema.text(newText)
    );
    tr.replaceWith(pos, pos + node.nodeSize, headingNode);
  } else if (isTopLevelParagraph && response.blockType === 'bulletItem') {
    const p = schema.nodes.paragraph.create({ blockId }, schema.text(newText));
    const li = schema.nodes.listItem.create({}, p);
    const ul = schema.nodes.bulletList.create({}, li);
    tr.replaceWith(pos, pos + node.nodeSize, ul);
  } else if (isTopLevelParagraph && response.blockType === 'orderedItem') {
    const p = schema.nodes.paragraph.create({ blockId }, schema.text(newText));
    const li = schema.nodes.listItem.create({}, p);
    const ol = schema.nodes.orderedList.create({}, li);
    tr.replaceWith(pos, pos + node.nodeSize, ol);
  } else if (
    isTopLevelParagraph &&
    response.blockType === 'taskItem' &&
    schema.nodes.taskList &&
    schema.nodes.taskItem
  ) {
    const p = schema.nodes.paragraph.create({ blockId }, schema.text(newText));
    const ti = schema.nodes.taskItem.create({ checked: false }, p);
    const tl = schema.nodes.taskList.create({}, ti);
    tr.replaceWith(pos, pos + node.nodeSize, tl);
  } else {
    // In-place text replacement inside paragraph / heading / listItem / taskItem
    const textStart = pos + 1;
    const textEnd = pos + node.nodeSize - 1;
    tr.insertText(newText, textStart, textEnd);
  }

  // Trigger brief visual glow on the furnished block
  tr.setMeta(FurnishingDecorationKey, { justAppliedId: blockId });
  view.dispatch(tr);
  return true;
}

/**
 * Transaction-safely restore the original user text for a previously furnished block.
 */
export function restoreOriginalBlock(
  editor: Editor,
  blockId: string,
  originalText: string
): boolean {
  const { state, view } = editor;
  const match = findBlockById(state.doc, blockId);
  if (!match) return false;

  const tr = state.tr;
  const { node, pos } = match;
  if (node.type.name === 'paragraph' || node.type.name === 'heading') {
    tr.insertText(originalText, pos + 1, pos + node.nodeSize - 1);
    view.dispatch(tr);
    return true;
  }
  return false;
}

/**
 * Update the set of pending block IDs highlighted with a subtle shimmer decoration.
 */
export function setPendingFurnishDecorations(
  editor: Editor,
  pendingIds: string[]
): void {
  if (editor.isDestroyed) return;
  const tr = editor.state.tr;
  tr.setMeta('addToHistory', false);
  tr.setMeta(FurnishingDecorationKey, { pendingIds });
  editor.view.dispatch(tr);
}

export const FurnishingExtension = Extension.create<{
  onLineCompleted?: (blockId: string) => void;
}>({
  name: 'folioFurnishing',

  addOptions() {
    return {
      onLineCompleted: undefined,
    };
  },

  addProseMirrorPlugins() {
    const onLineCompleted = this.options.onLineCompleted;

    return [
      new Plugin<FurnishingPluginState>({
        key: FurnishingDecorationKey,
        state: {
          init: () => ({
            pendingIds: new Set<string>(),
            justAppliedId: null,
          }),
          apply(tr, prev) {
            const meta = tr.getMeta(FurnishingDecorationKey) as
              | { pendingIds?: string[]; justAppliedId?: string | null }
              | undefined;
            if (!meta) return prev;
            return {
              pendingIds: meta.pendingIds
                ? new Set(meta.pendingIds)
                : prev.pendingIds,
              justAppliedId:
                meta.justAppliedId !== undefined
                  ? meta.justAppliedId
                  : prev.justAppliedId,
            };
          },
        },
        props: {
          decorations(state) {
            const pluginState = FurnishingDecorationKey.getState(state) as
              | FurnishingPluginState
              | undefined;
            if (!pluginState) return DecorationSet.empty;

            const decos: Decoration[] = [];
            state.doc.descendants((node, pos) => {
              const id = node.attrs?.blockId as string | undefined;
              if (!id) return;
              if (pluginState.pendingIds.has(id)) {
                decos.push(
                  Decoration.node(pos, pos + node.nodeSize, {
                    class: 'folio-furnishing-pending',
                  })
                );
              } else if (pluginState.justAppliedId === id) {
                decos.push(
                  Decoration.node(pos, pos + node.nodeSize, {
                    class: 'folio-furnishing-just-applied',
                  })
                );
              }
            });

            return DecorationSet.create(state.doc, decos);
          },
          handleKeyDown(view, event) {
            // Only observe plain Enter (not Shift+Enter, Cmd/Ctrl+Enter, IME composition)
            if (
              event.key !== 'Enter' ||
              event.shiftKey ||
              event.metaKey ||
              event.ctrlKey ||
              event.altKey ||
              event.isComposing
            ) {
              return false;
            }

            if (!onLineCompleted) return false;

            const { $from } = view.state.selection;
            const parentNode = $from.parent;
            const blockId = parentNode.attrs?.blockId as string | undefined;
            const text = parentNode.textContent.trim();

            if (blockId && text.length >= 3) {
              // Defer callback to next microtask so TipTap's own Enter split completes first
              queueMicrotask(() => {
                onLineCompleted(blockId);
              });
            }

            // Never block normal Enter behavior
            return false;
          },
        },
      }),
    ];
  },
});
