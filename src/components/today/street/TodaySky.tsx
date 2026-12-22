import { useEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "@/lib/cn";
import { houseColor, houseMood } from "@/lib/desk-marks";
import { t } from "@/lib/i18n";
import { subscribeSkin } from "@/lib/skins";
import type { Bot } from "@/state/store";
import type { StreetBot, StreetHouse, StreetScene } from "./scene";
import { skyAt } from "./sky";

/** The most houses one street holds; the rest are in the list below it. */
const HOUSES = 8;
const FRAME_MS = 1000 / 40;
/** The street moves while someone is at the computer, and a moment longer when a bot starts or finishes; then it rests on
 * its last picture, since drawing it takes a good part of a processor core. */
const MOVES_FOR_MS = 60_000;
const NEWS_FOR_MS = 10_000;
const AT_THE_COMPUTER = ["pointermove", "pointerdown", "wheel", "keydown", "focus"] as const;
/** Long enough to see the house leap before its chat opens. */
const OPEN_AFTER_MS = 520;

/** A dark skin keeps the street after dark, whatever the hour: bright daylight is not what the person chose. */
const NIGHT_HOUR = 18.75;
const hourNow = () => { const now = new Date(); return now.getHours() + now.getMinutes() / 60; };

/** A CSS colour, tokens resolved on this element, as three.js reads one. */
function resolved(element: HTMLElement, color: string): string {
  const probe = document.createElement("span");
  probe.style.color = color;
  element.append(probe);
  const value = getComputedStyle(probe).color;
  probe.remove();
  return value;
}

function word(mood: ReturnType<typeof houseMood>): string {
  return mood === "working" ? t("today.yourTeam.working") : mood === "waiting" ? t("today.yourTeam.waiting") : t("today.yourTeam.none");
}

/** What the street needs of a bot. */
export type SkyBot = Pick<Bot, "id" | "name" | "color"> & Partial<Pick<Bot, "hidden" | "busy" | "activity">>;

/** The sky at the person's hour over their street of bots, with the page's greeting on it. The street is decoration: the
 * list under it says the same and opens the same chats. Without WebGL the sky stays and the street takes no room. */
export function TodaySky<B extends SkyBot>({ bots, waitingIds, onOpenBot, welcome = false, children }: {
  bots: readonly B[];
  waitingIds: ReadonlySet<string>;
  onOpenBot: (bot: B) => void;
  /** The first run's street: everyone is up, whatever the hour, and a house says only its name. */
  welcome?: boolean;
  children: ReactNode;
}) {
  const root = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const bubble = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  const [hovered, setHovered] = useState<string | null>(null);
  const [skin, setSkin] = useState(0);
  const shown = bots.filter((bot) => !bot.hidden).slice(0, HOUSES);
  const ids = shown.map((bot) => `${bot.id}:${bot.name}:${bot.color}`).join("|");
  const live = useRef({ shown, waitingIds, onOpenBot });
  live.current = { shown, waitingIds, onOpenBot };
  const wake = useRef<(ms?: number) => void>(() => {});
  const moods = shown.map((bot) => (waitingIds.has(bot.id) ? "waiting" : houseMood(bot, 12)));
  const moodKey = moods.join("|");

  useEffect(() => subscribeSkin(() => setSkin((n) => n + 1)), []);
  useEffect(() => { wake.current(NEWS_FOR_MS); }, [moodKey]);

  useEffect(() => {
    const box = root.current!, el = canvas.current!;
    const still = matchMedia("(prefers-reduced-motion: reduce)");
    let scene: StreetScene | null = null, raf = 0, gone = false, visible = true, last = 0, over: string | null = null;
    let restsAt = performance.now() + MOVES_FOR_MS;
    let opening: ReturnType<typeof setTimeout> | undefined;

    const night = getComputedStyle(box).getPropertyValue("--code-color-scheme").trim() === "dark";
    const skyHour = () => (night ? NIGHT_HOUR : hourNow());
    const paint = () => {
      const sky = skyAt(skyHour());
      box.style.background = `linear-gradient(${sky.top} 40%, ${sky.bottom} 96%)`;
      box.dataset.sky = sky.light ? "light" : "dark";
    };
    const draw = (now: number) => {
      raf = 0;
      if (gone) return;
      const moving = !still.matches && document.hasFocus();
      if (now - last >= FRAME_MS || !moving) {
        last = now;
        const state: StreetBot[] = live.current.shown.map((bot) => {
          const waiting = live.current.waitingIds.has(bot.id) || houseMood(bot, 12) === "waiting";
          return { waiting, working: !waiting && houseMood(bot, 12) === "working" };
        });
        scene?.frame(now / 1000, skyHour(), moving, state, welcome || houseMood({}, hourNow()) === "awake");
        const at = over && scene?.anchors().find((anchor) => anchor.id === over);
        if (at && bubble.current) bubble.current.style.transform = `translate(${Math.round(Math.min(box.clientWidth - 110, Math.max(110, at.x)))}px, ${box.clientHeight - 34}px)`;
      }
      if (moving && visible && !document.hidden && now < restsAt) raf = requestAnimationFrame(draw);
    };
    /** Draws the street as it is now, and keeps it moving for `ms`. */
    wake.current = (ms = 0) => {
      restsAt = Math.max(restsAt, performance.now() + ms);
      if (!raf && !gone) raf = requestAnimationFrame(draw);
    };
    const fit = () => {
      scene?.resize(box.clientWidth, box.clientHeight, Math.min(230, box.clientHeight));
      wake.current();
    };
    const onMove = (event: PointerEvent) => {
      if (!scene) return;
      const rect = el.getBoundingClientRect();
      const next = scene.pointer(event.clientX - rect.left, event.clientY - rect.top);
      if (next !== over) setHovered(next);
      over = next;
      box.style.cursor = next ? "pointer" : "";
      if (still.matches) wake.current();
    };
    const onLeave = () => { scene?.leave(); over = null; setHovered(null); wake.current(); };
    const onClick = () => {
      const bot = live.current.shown.find((candidate) => candidate.id === over);
      if (!bot || !scene) return;
      if (still.matches) return live.current.onOpenBot(bot);
      scene.click(performance.now() / 1000);
      clearTimeout(opening);
      opening = setTimeout(() => live.current.onOpenBot(bot), OPEN_AFTER_MS);
    };
    const onWake = () => wake.current(MOVES_FOR_MS);
    // A street that holds still has nothing to do for a pointer elsewhere in the window.
    const onHere = () => { if (!still.matches && document.hasFocus()) onWake(); };

    paint();
    const minute = setInterval(() => { paint(); wake.current(); }, 60_000);
    const size = typeof ResizeObserver === "function" ? new ResizeObserver(fit) : null;
    size?.observe(box);
    const seen = typeof IntersectionObserver === "function" ? new IntersectionObserver(([entry]) => { visible = entry!.isIntersecting; if (visible) wake.current(); }) : null;
    seen?.observe(box);
    box.addEventListener("pointermove", onMove);
    box.addEventListener("pointerleave", onLeave);
    el.addEventListener("click", onClick);
    for (const event of AT_THE_COMPUTER) window.addEventListener(event, onHere, { passive: true });
    document.addEventListener("visibilitychange", onWake);
    if (ids) {
      void import("./scene").then(({ createStreet }) => {
        if (gone) return;
        const houses: StreetHouse[] = live.current.shown.map((bot) => {
          return { id: bot.id, color: resolved(box, houseColor(bot.name, bot.color)) };
        });
        scene = createStreet(el, houses);
        fit();
      }).catch(() => { if (!gone) setFailed(true); });
    }
    return () => {
      gone = true;
      cancelAnimationFrame(raf);
      clearInterval(minute);
      clearTimeout(opening);
      size?.disconnect();
      seen?.disconnect();
      box.removeEventListener("pointermove", onMove);
      box.removeEventListener("pointerleave", onLeave);
      el.removeEventListener("click", onClick);
      for (const event of AT_THE_COMPUTER) window.removeEventListener(event, onHere);
      document.removeEventListener("visibilitychange", onWake);
      scene?.dispose();
    };
  }, [ids, skin, welcome]);

  const name = shown.find((bot) => bot.id === hovered);
  const street = ids !== "" && !failed;
  return (
    <div ref={root} data-today-sky="" className="today-sky relative overflow-hidden">
      <canvas key={`${ids}:${skin}`} ref={canvas} aria-hidden="true" className={cn("absolute inset-0 size-full", !street && "hidden")} />
      <div className={cn("pointer-events-none relative mx-auto w-full max-w-[1120px] px-4 pt-16 sm:px-8 md:pt-11 lg:px-14", street ? "pb-[190px]" : "pb-10")}>{children}</div>
      <div ref={bubble} aria-hidden="true" className="pointer-events-none absolute left-0 top-0">
        {name && (
          <div className="-translate-x-1/2 whitespace-nowrap rounded-lg bg-[#fffdf6] px-3 py-1 text-center text-[13px] leading-[18px] text-[#1f1e1c] shadow-[0_10px_30px_-10px_rgb(17_19_42/0.4)]">
            <span className="font-medium">{name.name}</span>{!welcome && <span className="text-[#4a4e54]"> {word(moods[shown.indexOf(name)]!)}</span>}
          </div>
        )}
      </div>
    </div>
  );
}
