/**
 * Retained draw list: scenes describe *what* to draw as plain data commands
 * and a `Renderer` backend decides *how*. The core never touches a canvas, so
 * rendering output can be asserted in unit tests and the backend can be
 * swapped (Canvas 2D today, WebGL or a terminal tomorrow).
 *
 * Commands carry a layer; `commands()` returns them sorted by layer with a
 * stable sort, so submission order is preserved inside each layer.
 */
import type { Vec } from "./math";

export interface Style {
  readonly color: string;
  readonly fill?: boolean;
  readonly lineWidth?: number;
  readonly alpha?: number;
}

export type TextAlign = "left" | "center" | "right";

export type DrawCommand =
  | { readonly kind: "clear"; readonly layer: number; readonly color: string }
  | { readonly kind: "rect"; readonly layer: number; readonly x: number; readonly y: number; readonly w: number; readonly h: number; readonly style: Style }
  | { readonly kind: "circle"; readonly layer: number; readonly x: number; readonly y: number; readonly r: number; readonly style: Style }
  | {
      readonly kind: "poly";
      readonly layer: number;
      readonly points: readonly Vec[];
      readonly x: number;
      readonly y: number;
      readonly angle: number;
      readonly scale: number;
      readonly closed: boolean;
      readonly style: Style;
    }
  | {
      readonly kind: "text";
      readonly layer: number;
      readonly text: string;
      readonly x: number;
      readonly y: number;
      readonly size: number;
      readonly color: string;
      readonly align: TextAlign;
      readonly alpha: number;
    }
  | {
      readonly kind: "image";
      readonly layer: number;
      /** Asset key; the renderer resolves it to a platform image. */
      readonly key: string;
      readonly x: number;
      readonly y: number;
      readonly angle: number;
      readonly scale: number;
      readonly alpha: number;
    };

export interface PolyOptions {
  readonly angle?: number;
  readonly scale?: number;
  readonly closed?: boolean;
}

export interface TextOptions {
  readonly size?: number;
  readonly color?: string;
  readonly align?: TextAlign;
  readonly alpha?: number;
}

export interface ImageOptions {
  readonly angle?: number;
  readonly scale?: number;
  readonly alpha?: number;
}

export class DrawList {
  private items: DrawCommand[] = [];
  private currentLayer = 0;

  /** Set the layer for subsequent commands; higher layers draw on top. */
  layer(layer: number): this {
    this.currentLayer = layer;
    return this;
  }

  clear(color: string): this {
    return this.add({ kind: "clear", layer: this.currentLayer, color });
  }

  rect(x: number, y: number, w: number, h: number, style: Style): this {
    return this.add({ kind: "rect", layer: this.currentLayer, x, y, w, h, style });
  }

  circle(x: number, y: number, r: number, style: Style): this {
    return this.add({ kind: "circle", layer: this.currentLayer, x, y, r, style });
  }

  poly(points: readonly Vec[], x: number, y: number, style: Style, opts: PolyOptions = {}): this {
    return this.add({
      kind: "poly",
      layer: this.currentLayer,
      points,
      x,
      y,
      angle: opts.angle ?? 0,
      scale: opts.scale ?? 1,
      closed: opts.closed ?? true,
      style,
    });
  }

  text(text: string, x: number, y: number, opts: TextOptions = {}): this {
    return this.add({
      kind: "text",
      layer: this.currentLayer,
      text,
      x,
      y,
      size: opts.size ?? 16,
      color: opts.color ?? "#ffffff",
      align: opts.align ?? "left",
      alpha: opts.alpha ?? 1,
    });
  }

  image(key: string, x: number, y: number, opts: ImageOptions = {}): this {
    return this.add({
      kind: "image",
      layer: this.currentLayer,
      key,
      x,
      y,
      angle: opts.angle ?? 0,
      scale: opts.scale ?? 1,
      alpha: opts.alpha ?? 1,
    });
  }

  get length(): number {
    return this.items.length;
  }

  /** Commands in draw order (by layer, then submission order). */
  commands(): readonly DrawCommand[] {
    return [...this.items].sort((a, b) => a.layer - b.layer);
  }

  /** Empty the list for reuse next frame. */
  reset(): void {
    this.items = [];
    this.currentLayer = 0;
  }

  private add(command: DrawCommand): this {
    this.items.push(command);
    return this;
  }
}

/** A backend that turns a draw list into pixels (or anything else). */
export interface Renderer {
  render(list: DrawList): void;
}
