/**
 * Browser shell: the imperative edge of the program. It forwards keyboard
 * events and frame times into the engine, and hands the engine's draw list to
 * the Canvas renderer. Everything else lives in the engine and game modules.
 */
import { createGame } from "../game/createGame";
import { CanvasRenderer, type ResolvedImage } from "./canvasRenderer";
import { SoundBoard } from "./audio";
import { LocalHighScoreStore } from "./localHighScores";
import { createSpriteLoader } from "./spriteLoader";

const canvas = document.querySelector<HTMLCanvasElement>("#game");
const g = canvas?.getContext("2d");
if (!canvas || !g) throw new Error("canvas #game not found or 2D context unavailable");

const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
const game = createGame({
  seed: Date.now() >>> 0,
  highScores: new LocalHighScoreStore(),
  platformLoaders: { sprite: createSpriteLoader(pixelRatio) },
});

// Render at device resolution while the game thinks in logical pixels.
canvas.width = game.ctx.width * pixelRatio;
canvas.height = game.ctx.height * pixelRatio;
canvas.style.aspectRatio = `${game.ctx.width} / ${game.ctx.height}`;

const renderer = new CanvasRenderer(g, (key) => game.assets.getByKey(key) as ResolvedImage | undefined);
const sound = new SoundBoard();
sound.connect(game.events);

// Keys the game uses should not scroll the page.
const captured = new Set(game.input.actions.flatMap((a) => game.input.codesFor(a)));
addEventListener("keydown", (e) => {
  sound.unlock();
  if (e.code === "KeyM") sound.muted = !sound.muted;
  if (captured.has(e.code)) e.preventDefault();
  game.input.keyDown(e.code);
});
addEventListener("keyup", (e) => game.input.keyUp(e.code));
// Key-ups are lost while the tab is unfocused; release everything instead.
addEventListener("blur", () => game.input.reset());

// rAF timestamps mark the start of the frame and can be slightly earlier than
// a performance.now() taken during startup, so time starts at the first frame.
let last: number | undefined;
function frame(now: number): void {
  game.frame(last === undefined ? 0 : Math.max(0, now - last) / 1000);
  last = now;
  g!.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
  renderer.render(game.render());
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
