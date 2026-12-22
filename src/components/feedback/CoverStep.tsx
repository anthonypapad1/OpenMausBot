import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { boxBetween, finishShot, moveBox, sizeBox, type Box, type Shot } from "@/lib/feedback";
import { t } from "@/lib/i18n";

const STEP = 0.01;
const ARROWS: Record<string, [number, number]> = { ArrowLeft: [-STEP, 0], ArrowRight: [STEP, 0], ArrowUp: [0, -STEP], ArrowDown: [0, STEP] };
/** A click that slipped a little isn't a box. */
const TOO_SMALL = 0.004;
type Point = { x: number; y: number };
type Drag = { kind: "draw"; from: Point } | { kind: "move"; at: number; from: Point; box: Box };

/** The picture, large, with the boxes to black out. Nothing is painted until Use this screenshot makes the file. */
export function CoverStep({ canvas, again, onUse, onBack }: { canvas: HTMLCanvasElement; again: boolean; onUse: (shot: Shot) => void; onBack: () => void }) {
  const [boxes, setBoxes] = useState<Box[]>([]);
  const [drawing, setDrawing] = useState<Box | null>(null);
  const [state, setState] = useState<"ready" | "making" | "failed">("ready");
  const frame = useRef<HTMLDivElement>(null);
  const add = useRef<HTMLButtonElement>(null);
  const drag = useRef<Drag | null>(null);
  const focusLast = useRef(false);

  useEffect(() => {
    frame.current!.prepend(canvas);
    canvas.className = "block h-auto max-h-[calc(100vh-260px)] w-auto max-w-full select-none";
    canvas.setAttribute("aria-hidden", "true");
    add.current?.focus();
    return () => canvas.remove();
  }, [canvas]);
  useEffect(() => {
    if (!focusLast.current) return;
    focusLast.current = false;
    frame.current?.querySelector<HTMLElement>("[data-cover-box]:last-of-type")?.focus();
  }, [boxes]);

  const point = (event: PointerEvent): Point => {
    const area = frame.current!.getBoundingClientRect();
    return { x: (event.clientX - area.left) / area.width, y: (event.clientY - area.top) / area.height };
  };
  const change = (at: number, box: Box) => setBoxes((all) => all.map((each, index) => (index === at ? box : each)));
  const addBox = (box: Box) => { focusLast.current = true; setBoxes((all) => [...all, box]); };

  const down = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    const box = (event.target as HTMLElement).closest<HTMLElement>("[data-cover-box]");
    const from = point(event);
    event.currentTarget.setPointerCapture(event.pointerId);
    if (box) {
      const at = Number(box.dataset.coverBox);
      drag.current = { kind: "move", at, from, box: boxes[at]! };
    } else {
      event.preventDefault();
      drag.current = { kind: "draw", from };
    }
  };
  const move = (event: PointerEvent<HTMLDivElement>) => {
    const now = drag.current, to = point(event);
    if (now?.kind === "draw") setDrawing(boxBetween(now.from, to));
    else if (now) change(now.at, moveBox(now.box, to.x - now.from.x, to.y - now.from.y));
  };
  const up = (event: PointerEvent<HTMLDivElement>) => {
    const now = drag.current;
    drag.current = null;
    setDrawing(null);
    if (now?.kind !== "draw") return;
    const box = boxBetween(now.from, point(event));
    if (box.w > TOO_SMALL && box.h > TOO_SMALL) addBox(box);
  };
  const cancelDrag = () => { drag.current = null; setDrawing(null); };

  const key = (event: KeyboardEvent, at: number) => {
    const arrow = ARROWS[event.key];
    if (arrow) {
      event.preventDefault();
      change(at, (event.shiftKey ? sizeBox : moveBox)(boxes[at]!, ...arrow));
    } else if (event.key === "Delete" || event.key === "Backspace") {
      event.preventDefault();
      setBoxes(boxes.filter((_, index) => index !== at));
      add.current?.focus();
    }
  };
  const use = () => {
    setState("making");
    finishShot(canvas, boxes).then(onUse, () => setState("failed"));
  };
  const place = ({ x, y, w, h }: Box) => ({ left: `${x * 100}%`, top: `${y * 100}%`, width: `${w * 100}%`, height: `${h * 100}%` });

  return <>
    <p id="feedback-cover-how" className="text-[13px] leading-[18px] text-ink-secondary">{t("feedback.cover.how")}</p>
    <div className="flex justify-center">
      <div ref={frame} dir="ltr" role="group" aria-label={t("feedback.shot.alt")} aria-describedby="feedback-cover-how" data-cover-frame=""
        className="relative w-fit cursor-crosshair touch-none overflow-hidden rounded-lg border border-hairline"
        onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={cancelDrag}>
        {boxes.map((box, at) => (
          <button key={at} type="button" data-cover-box={at} aria-label={t("feedback.cover.box", { number: at + 1 })} aria-describedby="feedback-cover-keys" onKeyDown={(event) => key(event, at)}
            className="absolute cursor-move bg-black outline-none focus:outline-2 focus:outline-offset-0 focus:outline-focus" style={place(box)} />
        ))}
        {drawing && <div className="pointer-events-none absolute bg-black" style={place(drawing)} />}
      </div>
    </div>
    <p id="feedback-cover-keys" className="text-[12px] leading-4 text-ink-secondary">{t("feedback.cover.keys")}</p>
    {state === "failed" && <p role="alert" className="text-[13px] leading-[18px] text-danger">{t("feedback.shot.failed")}</p>}
    <div className="flex flex-wrap items-center gap-2">
      <button ref={add} type="button" className="ui-button" onClick={() => addBox({ x: 0.4, y: 0.45, w: 0.2, h: 0.1 })}>{t("feedback.cover.add")}</button>
      <button type="button" className="ui-button" disabled={!boxes.length} onClick={() => setBoxes(boxes.slice(0, -1))}>{t("feedback.cover.undo")}</button>
      <button type="button" className="ui-button ms-auto" onClick={onBack}>{t(again ? "feedback.cover.back" : "feedback.cover.discard")}</button>
      <button type="button" className="ui-button ui-button-primary" disabled={state === "making"} data-cover-use="" onClick={use}>{t("feedback.cover.use")}</button>
    </div>
  </>;
}
