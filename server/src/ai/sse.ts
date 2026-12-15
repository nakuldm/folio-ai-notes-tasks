import { AIProviderError } from './provider.js';

export interface SseEvent {
  event?: string;
  data: string;
}

/**
 * Reads a Server-Sent Events response while preserving the event name and all
 * data lines. Provider streams use event names to distinguish content,
 * completion, and error events.
 */
export async function* readSseEvents(response: Response): AsyncGenerator<SseEvent> {
  if (!response.body) {
    throw new AIProviderError(
      'INVALID_RESPONSE',
      'AI provider did not return a readable stream.',
      502
    );
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let eventName: string | undefined;
  let dataLines: string[] = [];

  const dispatch = (): SseEvent | undefined => {
    if (dataLines.length === 0 && eventName === undefined) {
      return undefined;
    }

    const event: SseEvent = {
      ...(eventName ? { event: eventName } : {}),
      data: dataLines.join('\n'),
    };
    eventName = undefined;
    dataLines = [];
    return event;
  };

  const handleLine = (line: string): SseEvent | undefined => {
    if (line === '') {
      return dispatch();
    }
    if (line.startsWith(':')) {
      return undefined;
    }

    const colonIndex = line.indexOf(':');
    const field = colonIndex === -1 ? line : line.slice(0, colonIndex);
    let value = colonIndex === -1 ? '' : line.slice(colonIndex + 1);
    if (value.startsWith(' ')) {
      value = value.slice(1);
    }

    if (field === 'event') {
      eventName = value;
    } else if (field === 'data') {
      dataLines.push(value);
    }

    return undefined;
  };

  const takeLine = (final: boolean): string | undefined => {
    const match = /[\r\n]/.exec(buffer);
    if (!match) {
      return undefined;
    }

    const index = match.index;
    const character = buffer[index];
    if (character === '\r' && index === buffer.length - 1 && !final) {
      return undefined;
    }

    let nextIndex = index + 1;
    if (character === '\r' && buffer[nextIndex] === '\n') {
      nextIndex += 1;
    }
    const line = buffer.slice(0, index);
    buffer = buffer.slice(nextIndex);
    return line;
  };

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        buffer += decoder.decode();
        break;
      }

      buffer += decoder.decode(value, { stream: true });
      let line: string | undefined;
      while ((line = takeLine(false)) !== undefined) {
        const event = handleLine(line);
        if (event) {
          yield event;
        }
      }
    }

    let line: string | undefined;
    while ((line = takeLine(true)) !== undefined) {
      const event = handleLine(line);
      if (event) {
        yield event;
      }
    }

    if (buffer) {
      const event = handleLine(buffer);
      if (event) {
        yield event;
      }
    }

    const finalEvent = dispatch();
    if (finalEvent) {
      yield finalEvent;
    }
  } finally {
    reader.releaseLock();
  }
}
