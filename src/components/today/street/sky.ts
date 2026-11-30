// The sky over the Today page at an hour of the day. The website's hero (anthonypapad1/corso, street/day.ts) has the same one.

interface SkyKey {
  h: number;
  top: string;
  bottom: string;
  night: number;
}

const SKY: SkyKey[] = [
  { h: 5.5, top: "#11132a", bottom: "#2b2d63", night: 1 },
  { h: 6.5, top: "#1f2256", bottom: "#c98a8c", night: 0.78 },
  { h: 6.9, top: "#3b4396", bottom: "#f2a98c", night: 0.5 },
  { h: 7.25, top: "#c6d2f4", bottom: "#ffd0a8", night: 0.14 },
  { h: 8.6, top: "#e6ecf5", bottom: "#f2f1ec", night: 0 },
  { h: 14.6, top: "#e6ecf5", bottom: "#f2f1ec", night: 0 },
  { h: 16.4, top: "#f7dfae", bottom: "#f7c496", night: 0.05 },
  { h: 16.9, top: "#f3c9a0", bottom: "#f5a877", night: 0.16 },
  { h: 17.3, top: "#4a479c", bottom: "#f08a66", night: 0.45 },
  { h: 18.4, top: "#1d1f50", bottom: "#7a5590", night: 0.9 },
  { h: 19.5, top: "#11132a", bottom: "#2b2d63", night: 1 },
];

type RGB = [number, number, number];
const rgb = (hex: string): RGB => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as RGB;
const mix = (a: RGB, b: RGB, k: number): RGB => a.map((v, i) => Math.round(v + (b[i]! - v) * k)) as RGB;
const css = (c: RGB) => `rgb(${c.join(" ")})`;
const luminance = (c: RGB) => {
  const [r, g, b] = c.map((v) => {
    const s = v / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
};

export interface Sky {
  top: string;
  bottom: string;
  night: number;
  /** Whether dark text reads on the top of the sky, where the headline sits. */
  light: boolean;
}

export function skyAt(hour: number): Sky {
  let i = SKY.findIndex((k) => k.h > hour);
  if (i <= 0) i = hour <= SKY[0]!.h ? 1 : SKY.length - 1;
  const a = SKY[i - 1]!;
  const b = SKY[i]!;
  const raw = Math.min(1, Math.max(0, (hour - a.h) / (b.h - a.h)));
  const k = raw * raw * (3 - 2 * raw);
  const top = mix(rgb(a.top), rgb(b.top), k);
  const bottom = mix(rgb(a.bottom), rgb(b.bottom), k);
  return {
    top: css(top),
    bottom: css(bottom),
    night: a.night + (b.night - a.night) * k,
    light: luminance(top) > 0.2,
  };
}
