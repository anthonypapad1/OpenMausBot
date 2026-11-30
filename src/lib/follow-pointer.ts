/** How far, in the picture's own units, an eye moves toward the pointer. */
const REACH = 4;
const FULL_AT = 320;

const faces = new Set<HTMLElement>();
let x = 0, y = 0, frame = 0, listening = false;

const still = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

function look(): void {
  frame = 0;
  const places = [...faces].map((face) => [face, face.getBoundingClientRect()] as const);
  for (const [face, box] of places) {
    if (box.bottom < 0 || box.top > innerHeight || box.width === 0) continue;
    const dx = x - (box.left + box.width / 2), dy = y - (box.top + box.height / 2);
    const far = Math.hypot(dx, dy) || 1;
    const pull = Math.min(1, far / FULL_AT) * REACH;
    face.style.setProperty("--look-x", `${((dx / far) * pull).toFixed(2)}px`);
    face.style.setProperty("--look-y", `${((dy / far) * pull).toFixed(2)}px`);
  }
}

function onMove(event: PointerEvent): void {
  x = event.clientX;
  y = event.clientY;
  if (!frame && !still()) frame = requestAnimationFrame(look);
}

/** Keeps --look-x and --look-y on the element pointing at the pointer, with one listener for every face on the page. */
export function followPointer(face: HTMLElement): () => void {
  faces.add(face);
  if (!listening) {
    listening = true;
    window.addEventListener("pointermove", onMove, { passive: true });
  }
  return () => {
    faces.delete(face);
    if (faces.size > 0) return;
    listening = false;
    window.removeEventListener("pointermove", onMove);
    cancelAnimationFrame(frame);
    frame = 0;
  };
}
