// Generic SSE utilities: parser and backoff helpers
// This file is pure (no React), making it easy to unit test with Vitest.

export type ParsedEvent = {
  id?: string;
  event?: string; // defaults to 'message' if not provided
  data?: string; // raw text (may be JSON)
};

// Internal parser state across chunks
type ParserState = {
  buffer: string;
  currentEventType: string;
  currentData: string;
  currentId: string;
  retryHintMs: number | null;
};

const initialState: ParserState = {
  buffer: "",
  currentEventType: "",
  currentData: "",
  currentId: "",
  retryHintMs: null,
};

export class SSEParser {
  private state: ParserState;

  constructor() {
    this.state = { ...initialState };
  }

  reset() {
    this.state = { ...initialState };
  }

  consumeRetryHint(): number | undefined {
    const hint = this.state.retryHintMs ?? undefined;
    this.state.retryHintMs = null;
    return hint;
  }

  // Push a raw text chunk (UTF-8 decoded) and receive zero or more parsed events
  push(chunk: string): ParsedEvent[] {
    const out: ParsedEvent[] = [];
    if (!chunk) return out;

    // Normalize CRLF to LF while preserving any partial lines in buffer
    this.state.buffer += chunk.replace(/\r\n/g, "\n");
    const lines = this.state.buffer.split("\n");
    this.state.buffer = lines.pop() || ""; // keep last partial line in buffer

    const emit = () => {
      const { currentEventType, currentData, currentId } = this.state;
      const hasData = currentData.trim().length > 0;
      // Only emit if there's actual data; id/event alone aren't meaningful without data
      if (!hasData) {
        // Reset state but don't emit
        this.state.currentEventType = "";
        this.state.currentData = "";
        this.state.currentId = "";
        return;
      }
      out.push({
        id: currentId || undefined,
        event: (currentEventType || undefined),
        data: currentData.replace(/\n$/, ""),
      });
      this.state.currentEventType = "";
      this.state.currentData = "";
      this.state.currentId = "";
    };

    for (const line of lines) {
      if (!line) {
        // blank line terminates an event
        emit();
        continue;
      }
      if (line.startsWith(":")) {
        // comment/heartbeat => ignore but could be used to reset stall timers by caller
        continue;
      }
      if (line.startsWith("event:")) {
        // new event type encountered => only emit previous if there's something to emit
        if (this.state.currentData.trim().length > 0) {
          emit();
        } else {
          // Just clear event and data, but preserve id for next event
          this.state.currentEventType = "";
          this.state.currentData = "";
        }
        this.state.currentEventType = line.substring(6).trim();
        continue;
      }
      if (line.startsWith("data:")) {
        // SSE spec: after "data:", if there's a single space, strip it, then append rest + newline
        const content = line.substring(5);
        this.state.currentData += (content.startsWith(" ") ? content.substring(1) : content) + "\n";
        continue;
      }
      if (line.startsWith("id:")) {
        this.state.currentId = line.substring(3).trim();
        continue;
      }
      if (line.startsWith("retry:")) {
        // server hint; caller may choose to read and apply
        const retryMs = parseInt(line.substring(6).trim(), 10);
        if (!Number.isNaN(retryMs) && retryMs >= 0) {
          this.state.retryHintMs = retryMs;
        }
        continue;
      }
      // Unknown line; ignore to be resilient
    }

    return out;
  }
}

// Exponential backoff with jitter helper
export function nextBackoff(attempt: number, baseMs = 1000, capMs = 30000): number {
  // attempt: 0,1,2,3...
  const exp = Math.min(capMs, baseMs * Math.pow(2, attempt));
  // Full jitter: random between 0 and exp
  return Math.floor(Math.random() * exp);
}

// Safe JSON parse utility (doesn't throw)
export function tryParseJSON(text: string): unknown | string {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}
