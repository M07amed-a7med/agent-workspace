/** How long a reply took, kept in its metadata for the UI and the numbers. */
export type ReplyTiming = {
  /** From the message reaching the API until its sandbox could be used. */
  sandboxReadyMs?: number;
  /** Until the first text, thinking or tool call. */
  firstTokenMs?: number;
  /** How long the agent worked on the reply. */
  totalMs: number;
};

/**
 * Times one turn. When the turn continues a reply after the user answered
 * the agent's question, `before` is what the reply took until it paused: the
 * turn adds to it, so the time spent waiting for the answer isn't counted.
 */
export class TurnTiming {
  private readonly started: number;
  private sandboxReadyMs?: number;
  private firstTokenMs?: number;

  constructor(
    private readonly before?: ReplyTiming,
    private readonly now: () => number = () => performance.now(),
  ) {
    this.started = now();
  }

  sandboxReady() {
    this.sandboxReadyMs ??= this.elapsed();
  }

  firstToken() {
    this.firstTokenMs ??= this.elapsed();
  }

  summary(): ReplyTiming {
    return {
      // The reply started before its question: that's when its sandbox and
      // its first token were ready.
      sandboxReadyMs: this.before?.sandboxReadyMs ?? this.sandboxReadyMs,
      firstTokenMs: this.before?.firstTokenMs ?? this.firstTokenMs,
      totalMs: (this.before?.totalMs ?? 0) + this.elapsed(),
    };
  }

  describe() {
    const { sandboxReadyMs, firstTokenMs, totalMs } = this.summary();
    return `sandbox ${sandboxReadyMs ?? '-'} ms, first token ${firstTokenMs ?? '-'} ms, total ${totalMs} ms`;
  }

  private elapsed() {
    return Math.round(this.now() - this.started);
  }
}

/** The timing in a saved reply's metadata, if it has one. */
export function readTiming(metadata: unknown): ReplyTiming | undefined {
  const timing = (metadata as { timing?: Partial<ReplyTiming> } | null)?.timing;
  return typeof timing?.totalMs === 'number'
    ? (timing as ReplyTiming)
    : undefined;
}
