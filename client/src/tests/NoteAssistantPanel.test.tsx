// @vitest-environment jsdom

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NoteAssistantPanel } from '../components/NoteAssistantPanel';

const mocks = vi.hoisted(() => ({
  streamNoteAssist: vi.fn(),
}));

vi.mock('../api/client', () => ({
  api: {
    streamNoteAssist: mocks.streamNoteAssist,
  },
}));

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

describe('NoteAssistantPanel', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    mocks.streamNoteAssist.mockReset();
  });

  it('does not allow partial output to be applied after a stream error', async () => {
    mocks.streamNoteAssist.mockImplementation(
      async (
        _payload: unknown,
        onChunk: (chunk: string) => void
      ): Promise<void> => {
        onChunk('Partial provider output');
        throw new Error('Provider stream failed.');
      }
    );
    const onReplaceNote = vi.fn();
    const onAppendToNote = vi.fn();

    await act(async () => {
      root.render(
        <NoteAssistantPanel
          open
          noteTitle="Test note"
          notePlainText="Original note content"
          onClose={vi.fn()}
          onReplaceNote={onReplaceNote}
          onAppendToNote={onAppendToNote}
        />
      );
    });

    const summarizeButton = Array.from(container.querySelectorAll('button')).find(
      (button) => button.textContent?.includes('Summarize note')
    );
    expect(summarizeButton).toBeDefined();

    await act(async () => {
      summarizeButton?.click();
    });

    const replaceButton = Array.from(container.querySelectorAll('button')).find(
      (button) => button.textContent?.includes('Replace')
    );
    const appendButton = Array.from(container.querySelectorAll('button')).find(
      (button) => button.textContent?.includes('Append')
    );

    expect(container.textContent).toContain('Partial provider output');
    expect(container.textContent).toContain('Provider stream failed.');
    expect((replaceButton as HTMLButtonElement).disabled).toBe(true);
    expect((appendButton as HTMLButtonElement).disabled).toBe(true);

    await act(async () => {
      replaceButton?.click();
      appendButton?.click();
    });

    expect(onReplaceNote).not.toHaveBeenCalled();
    expect(onAppendToNote).not.toHaveBeenCalled();
  });
});
