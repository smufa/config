import { parseWithInkling } from "./parse";
import type { Span } from "./spans";

interface Request {
  id: number;
  text: string;
}

type WorkerScope = {
  onmessage: ((event: MessageEvent<Request>) => void) | null;
  postMessage(message: unknown): void;
};

const scope = self as unknown as WorkerScope;

scope.onmessage = async (event) => {
  const { id, text } = event.data;
  try {
    const spans: Span[] = await parseWithInkling(text);
    scope.postMessage({ id, spans });
  } catch (error) {
    scope.postMessage({
      id,
      error: error instanceof Error ? error.message : String(error),
    });
  }
};
