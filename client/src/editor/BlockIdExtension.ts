import { Extension } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';

const TARGET_TYPES = new Set(['paragraph', 'heading', 'listItem', 'taskItem']);

export function generateBlockId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `blk_${crypto.randomUUID().slice(0, 12)}`;
  }
  return `blk_${Math.random().toString(36).slice(2, 12)}_${Date.now().toString(36)}`;
}

export const BlockIdPluginKey = new PluginKey('folioBlockId');

/**
 * Assigns a stable, unique `blockId` attribute to every paragraph, heading,
 * listItem, and taskItem node. When Enter splits a block, ProseMirror copies
 * attributes to the new block; `appendTransaction` detects the duplicate ID
 * and assigns a fresh ID to the newly created second block while keeping the
 * completed first block's ID intact.
 */
export const BlockIdExtension = Extension.create({
  name: 'blockId',

  addGlobalAttributes() {
    return [
      {
        types: Array.from(TARGET_TYPES),
        attributes: {
          blockId: {
            default: null,
            parseHTML: (element) => element.getAttribute('data-block-id'),
            renderHTML: (attributes) => {
              if (!attributes.blockId) return {};
              return { 'data-block-id': attributes.blockId };
            },
          },
        },
      },
    ];
  },

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: BlockIdPluginKey,
        appendTransaction(_transactions, _oldState, newState) {
          const seen = new Set<string>();
          let tr = newState.tr;
          let modified = false;

          newState.doc.descendants((node, pos) => {
            if (!TARGET_TYPES.has(node.type.name)) return;
            const currentId = node.attrs.blockId as string | null;
            if (!currentId || seen.has(currentId)) {
              const nextId = generateBlockId();
              seen.add(nextId);
              tr = tr.setNodeMarkup(pos, undefined, {
                ...node.attrs,
                blockId: nextId,
              });
              modified = true;
            } else {
              seen.add(currentId);
            }
          });

          if (!modified) return null;
          tr.setMeta('addToHistory', false);
          return tr;
        },
      }),
    ];
  },
});
