/**
 * Asset manager: typed handles, pluggable loaders, caching, and load reports.
 *
 * Game code declares assets as typed handles (`defineAsset<Polygon[]>(...)`)
 * and looks them up with `assets.get(handle)`, which returns the right type
 * without casts at the call site. How an asset is produced is decided by a
 * loader registered per *kind*: the core registers pure loaders (procedural
 * geometry), the browser layer registers loaders that need the DOM (sprites
 * rasterized onto offscreen canvases). Tests register fakes.
 *
 * Loading is async and reports progress; failures are collected rather than
 * aborting the whole batch, so a loading screen can show exactly what broke.
 */
export interface AssetHandle<T> {
  readonly kind: string;
  readonly key: string;
  readonly params: unknown;
  /** Phantom field that carries `T` through the type system; never set. */
  readonly __type?: T;
}

export function defineAsset<T>(kind: string, key: string, params?: unknown): AssetHandle<T> {
  return { kind, key, params };
}

export type Loader = (handle: AssetHandle<unknown>) => Promise<unknown>;

export interface LoadProgress {
  readonly done: number;
  readonly failed: number;
  readonly total: number;
}

export interface LoadReport {
  readonly loaded: readonly string[];
  readonly failed: readonly { readonly key: string; readonly error: Error }[];
}

export class MissingAssetError extends Error {
  override name = "MissingAssetError";
}

interface Entry {
  readonly kind: string;
  readonly value: unknown;
}

export class AssetManager {
  private readonly loaders = new Map<string, Loader>();
  private readonly cache = new Map<string, Entry>();
  private readonly inflight = new Map<string, Promise<unknown>>();

  register(kind: string, loader: Loader): void {
    if (this.loaders.has(kind)) throw new Error(`a loader for kind "${kind}" is already registered`);
    this.loaders.set(kind, loader);
  }

  hasLoader(kind: string): boolean {
    return this.loaders.has(kind);
  }

  /** Load one asset. Concurrent requests for the same key share one promise. */
  async load<T>(handle: AssetHandle<T>): Promise<T> {
    const cached = this.cache.get(handle.key);
    if (cached) return this.checkKind(handle, cached) as T;

    const running = this.inflight.get(handle.key);
    if (running) return (await running) as T;

    const loader = this.loaders.get(handle.kind);
    if (!loader) throw new Error(`no loader registered for kind "${handle.kind}" (asset "${handle.key}")`);

    const promise = loader(handle).then((value) => {
      this.cache.set(handle.key, { kind: handle.kind, value });
      return value;
    });
    this.inflight.set(handle.key, promise);
    try {
      return (await promise) as T;
    } finally {
      this.inflight.delete(handle.key);
    }
  }

  /** Load a batch, reporting progress after each asset settles. Never rejects. */
  async loadAll(handles: readonly AssetHandle<unknown>[], onProgress?: (p: LoadProgress) => void): Promise<LoadReport> {
    const unique = [...new Map(handles.map((h) => [h.key, h])).values()];
    const loaded: string[] = [];
    const failed: { key: string; error: Error }[] = [];
    const report = () => onProgress?.({ done: loaded.length, failed: failed.length, total: unique.length });

    await Promise.all(
      unique.map(async (handle) => {
        try {
          await this.load(handle);
          loaded.push(handle.key);
        } catch (err) {
          failed.push({ key: handle.key, error: err instanceof Error ? err : new Error(String(err)) });
        }
        report();
      }),
    );
    return { loaded, failed };
  }

  has(handle: AssetHandle<unknown>): boolean {
    return this.cache.has(handle.key);
  }

  get<T>(handle: AssetHandle<T>): T {
    const entry = this.cache.get(handle.key);
    if (!entry) throw new MissingAssetError(`asset "${handle.key}" is not loaded`);
    return this.checkKind(handle, entry) as T;
  }

  /** Untyped lookup by key, for renderers that only see keys in draw commands. */
  getByKey(key: string): unknown {
    return this.cache.get(key)?.value;
  }

  unload(handle: AssetHandle<unknown>): boolean {
    return this.cache.delete(handle.key);
  }

  get size(): number {
    return this.cache.size;
  }

  private checkKind(handle: AssetHandle<unknown>, entry: Entry): unknown {
    if (entry.kind !== handle.kind) {
      throw new Error(`asset "${handle.key}" was loaded as "${entry.kind}", requested as "${handle.kind}"`);
    }
    return entry.value;
  }
}
