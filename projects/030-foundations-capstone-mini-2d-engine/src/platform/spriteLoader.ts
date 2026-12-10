/**
 * Browser loader for the "sprite" asset kind: rasterizes a vector recipe onto
 * an offscreen canvas once, at device pixel ratio for crisp edges. The result
 * is a canvas whose logical width/height match the recipe.
 */
import type { Loader } from "../engine";
import type { SpriteRecipe } from "../game/assets";
import type { ResolvedImage } from "./canvasRenderer";

function isRecipe(value: unknown): value is SpriteRecipe {
  const r = value as Partial<SpriteRecipe> | null;
  return typeof r?.width === "number" && typeof r.height === "number" && Array.isArray(r.paths);
}

export function createSpriteLoader(pixelRatio: number): Loader {
  return async (handle) => {
    if (!isRecipe(handle.params)) throw new TypeError(`sprite "${handle.key}" has no valid recipe`);
    const recipe = handle.params;
    const canvas = document.createElement("canvas");
    canvas.width = Math.ceil(recipe.width * pixelRatio);
    canvas.height = Math.ceil(recipe.height * pixelRatio);
    const g = canvas.getContext("2d");
    if (!g) throw new Error("2D canvas not supported");
    g.scale(pixelRatio, pixelRatio);
    g.translate(recipe.width / 2, recipe.height / 2);
    for (const path of recipe.paths) {
      g.beginPath();
      path.points.forEach((p, i) => (i === 0 ? g.moveTo(p.x, p.y) : g.lineTo(p.x, p.y)));
      g.closePath();
      if (path.fill) {
        g.fillStyle = path.fill;
        g.fill();
      }
      if (path.stroke) {
        g.strokeStyle = path.stroke;
        g.lineWidth = path.lineWidth ?? 1;
        g.lineJoin = "round";
        g.stroke();
      }
    }
    const sprite: ResolvedImage = { image: canvas, width: recipe.width, height: recipe.height };
    return sprite;
  };
}

