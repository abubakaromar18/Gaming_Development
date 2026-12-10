/**
 * Reusable loading screen. On enter it starts loading a manifest through the
 * asset manager; each update it checks whether loading finished. On success it
 * replaces itself with the scene returned by `next`; on failure it stays and
 * lists the assets that broke instead of letting the game crash later with a
 * confusing "missing asset" error.
 */
import type { AssetHandle, LoadProgress, LoadReport } from "./assets";
import type { DrawList } from "./draw";
import type { EngineContext } from "./engine";
import type { EventMap } from "./events";
import type { Scene } from "./scenes";

export interface LoadingSceneOptions<E extends EventMap, A extends string> {
  readonly manifest: readonly AssetHandle<unknown>[];
  readonly next: () => Scene<EngineContext<E, A>>;
  readonly title?: string;
}

export class LoadingScene<E extends EventMap, A extends string> implements Scene<EngineContext<E, A>> {
  readonly name = "loading";
  private progress: LoadProgress = { done: 0, failed: 0, total: 0 };
  private report: LoadReport | undefined;

  constructor(private readonly options: LoadingSceneOptions<E, A>) {}

  get failures(): LoadReport["failed"] {
    return this.report?.failed ?? [];
  }

  enter(ctx: EngineContext<E, A>): void {
    this.progress = { done: 0, failed: 0, total: this.options.manifest.length };
    void ctx.assets
      .loadAll(this.options.manifest, (p) => {
        this.progress = p;
      })
      .then((report) => {
        this.report = report;
      });
  }

  update(ctx: EngineContext<E, A>): void {
    if (this.report && this.report.failed.length === 0) ctx.scenes.replace(this.options.next());
  }

  render(ctx: EngineContext<E, A>, draw: DrawList): void {
    const { width, height } = ctx;
    draw.clear("#05070c");
    draw.text(this.options.title ?? "LOADING", width / 2, height / 2 - 40, { size: 20, color: "#9fb3d9", align: "center" });

    const barW = width * 0.5;
    const x = (width - barW) / 2;
    const y = height / 2;
    const fraction = this.progress.total === 0 ? 1 : (this.progress.done + this.progress.failed) / this.progress.total;
    draw.rect(x, y, barW, 10, { color: "#2a3245", fill: false, lineWidth: 1 });
    draw.rect(x, y, barW * fraction, 10, { color: "#7cc4ff", fill: true });

    this.failures.forEach((f, i) => {
      draw.text(`failed: ${f.key} — ${f.error.message}`, width / 2, y + 40 + i * 20, { size: 13, color: "#ff6b6b", align: "center" });
    });
  }
}
