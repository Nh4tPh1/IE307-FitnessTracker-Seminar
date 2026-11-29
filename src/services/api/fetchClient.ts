export interface FetchOptions extends RequestInit {
  timeoutMs?: number;
}

export class RequestTimeoutError extends Error {
  constructor(timeoutMs: number) {
    super(`Request timed out after ${timeoutMs}ms`);
    this.name = 'RequestTimeoutError';
  }
}

/**
 * HTTP wrapper enforcing AbortController timeouts and forwarding caller signals
 * (Slide 05 / Slide 09 networking best practices).
 */
export async function fetchWithTimeout(url: string, options: FetchOptions = {}): Promise<Response> {
  const { timeoutMs = 10000, signal: externalSignal, ...rest } = options;
  const controller = new AbortController();

  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort();
    } else {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }

  const timer = setTimeout(() => {
    controller.abort();
  }, timeoutMs);

  try {
    return await fetch(url, { ...rest, signal: controller.signal });
  } catch (error) {
    if (controller.signal.aborted && !externalSignal?.aborted) {
      throw new RequestTimeoutError(timeoutMs);
    }
    throw error;
  } finally {
    clearTimeout(timer);
    externalSignal?.removeEventListener('abort', onExternalAbort);
  }
}

/**
 * Guards async workflows against out-of-order stale responses (Slide 09: generation + abort).
 */
export class RequestRaceGuard {
  private generation = 0;
  private activeController: AbortController | null = null;

  start(): { generation: number; signal: AbortSignal } {
    this.activeController?.abort();
    this.generation += 1;
    this.activeController = new AbortController();
    return {
      generation: this.generation,
      signal: this.activeController.signal,
    };
  }

  isCurrent(gen: number): boolean {
    return gen === this.generation;
  }

  abortAll(): void {
    this.generation += 1;
    this.activeController?.abort();
    this.activeController = null;
  }
}
