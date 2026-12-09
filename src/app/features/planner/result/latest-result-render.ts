interface FrameRequest<Frame> {
  key: string;
  cache: { get(key: string): Frame | undefined; cache(key: string, frame: Frame): void };
  isCurrent(): boolean;
  hide(): void;
  show(frame: Frame, cached: boolean): boolean;
  draw(isCurrent: () => boolean): Promise<Frame | null>;
}

/** Serializes rendering through one Plotly host and drops superseded requests. */
export class LatestResultRender {
  private revision = 0;
  private pending: Promise<unknown> = Promise.resolve();
  get version(): number {
    return this.revision;
  }
  whenIdle(): Promise<unknown> {
    return this.pending;
  }
  invalidate(): void {
    this.revision++;
  }
  render(work: (current: () => boolean) => Promise<boolean>): Promise<boolean> {
    const revision = ++this.revision;
    const current = () => revision === this.revision;
    const next = this.pending.then(() => (current() ? work(current) : false));
    this.pending = next.catch(() => undefined);
    return next;
  }

  renderFrame<Frame>(request: FrameRequest<Frame>): Promise<boolean> {
    request.hide();
    return this.render(async (current) => {
      const active = () => current() && request.isCurrent();
      if (!active()) return false;
      const cached = request.cache.get(request.key);
      const frame = cached ?? (await request.draw(active));
      if (!active()) return false;
      const shown = frame != null && request.show(frame, cached != null);
      if (!active()) return false;
      if (!shown) {
        request.hide();
        return false;
      }
      if (cached == null && frame != null) request.cache.cache(request.key, frame);
      return true;
    });
  }
}
