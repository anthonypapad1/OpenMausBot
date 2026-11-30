import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";

// One bot: a little house with someone peeking out of its window. Built from
// geometry rather than a picture so every bot is the same shape in its own
// exact colour, and so light, eyes and body move separately.

const INK = "#1f1e1c";
const LAMP = new THREE.Color("#ffc863");

/** A closed outline with each corner rounded by its own radius. */
function rounded(points: [number, number, number][], into: THREE.Path): void {
  const n = points.length;
  for (let i = 0; i < n; i++) {
    const [px, py] = points[(i + n - 1) % n]!;
    const [x, y, r] = points[i]!;
    const [nx, ny] = points[(i + 1) % n]!;
    const inLen = Math.hypot(px - x, py - y);
    const outLen = Math.hypot(nx - x, ny - y);
    const ax = x + ((px - x) / inLen) * r;
    const ay = y + ((py - y) / inLen) * r;
    const bx = x + ((nx - x) / outLen) * r;
    const by = y + ((ny - y) / outLen) * r;
    if (i === 0) into.moveTo(ax, ay);
    else into.lineTo(ax, ay);
    into.quadraticCurveTo(x, y, bx, by);
  }
  into.closePath();
}

const windowOutline = (grow: number): [number, number, number][] => [
  [-0.56 - grow, 0.66 - grow, 0.08],
  [0.56 + grow, 0.66 - grow, 0.08],
  [0.56 + grow, 1.44 + grow, 0.3 + grow],
  [-0.56 - grow, 1.44 + grow, 0.3 + grow],
];

interface Shared {
  wall: THREE.ExtrudeGeometry;
  frame: THREE.ExtrudeGeometry;
  sill: RoundedBoxGeometry;
  room: THREE.ShapeGeometry;
  foot: THREE.SphereGeometry;
  eye: THREE.SphereGeometry;
  glint: THREE.SphereGeometry;
  lid: THREE.TorusGeometry;
  hit: THREE.BoxGeometry;
  glow: THREE.Texture;
  pool: THREE.PlaneGeometry;
}

function radial(stops: [number, string][]): THREE.Texture {
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const g = c.getContext("2d")!;
  const grad = g.createRadialGradient(128, 128, 0, 128, 128, 128);
  for (const [at, color] of stops) grad.addColorStop(at, color);
  g.fillStyle = grad;
  g.fillRect(0, 0, 256, 256);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function sharedParts(): Shared {
  const body = new THREE.Shape();
  rounded(
    [
      [-0.92, 0.12, 0.26],
      [0.92, 0.12, 0.26],
      [0.92, 1.52, 0.2],
      [0, 2.34, 0.2],
      [-0.92, 1.52, 0.2],
    ],
    body,
  );
  const hole = new THREE.Path();
  rounded(windowOutline(0.1).reverse(), hole);
  body.holes.push(hole);

  const frame = new THREE.Shape();
  rounded(windowOutline(0.12), frame);
  const inner = new THREE.Path();
  rounded(windowOutline(0.01).reverse(), inner);
  frame.holes.push(inner);

  const room = new THREE.Shape();
  rounded(windowOutline(0.14), room);

  const wall = new THREE.ExtrudeGeometry(body, { depth: 0.6, bevelEnabled: true, bevelThickness: 0.15, bevelSize: 0.12, bevelSegments: 10, curveSegments: 28 });
  wall.translate(0, 0, -0.15);
  const frameGeo = new THREE.ExtrudeGeometry(frame, { depth: 0.1, bevelEnabled: true, bevelThickness: 0.05, bevelSize: 0.04, bevelSegments: 5, curveSegments: 24 });
  frameGeo.translate(0, 0, 0.6);

  return {
    wall,
    frame: frameGeo,
    sill: new RoundedBoxGeometry(1.62, 0.17, 0.42, 6, 0.08),
    room: new THREE.ShapeGeometry(room, 24),
    foot: new THREE.SphereGeometry(0.27, 32, 24),
    eye: new THREE.SphereGeometry(0.1, 28, 20),
    glint: new THREE.SphereGeometry(0.026, 12, 10),
    lid: new THREE.TorusGeometry(0.1, 0.021, 10, 24, Math.PI),
    hit: new THREE.BoxGeometry(2.3, 2.7, 1.6),
    glow: radial([
      [0, "rgba(255,206,110,1)"],
      [0.35, "rgba(255,190,90,0.38)"],
      [1, "rgba(255,180,80,0)"],
    ]),
    pool: new THREE.PlaneGeometry(1, 1),
  };
}

export interface HouseState {
  /** 0 asleep and dark, 1 awake with the light on. */
  lit: number;
  night: number;
  /** Where the eyes look, each −1 to 1. */
  lookX: number;
  lookY: number;
  /** Eyes open though it has nothing to do. */
  awake: boolean;
  /** 0 to 1: how far it pops up to see who is there. */
  peek: number;
  time: number;
  moving: boolean;
}

export class House {
  readonly group = new THREE.Group();
  readonly hit: THREE.Mesh;
  private readonly body = new THREE.Group();
  private readonly eyes = new THREE.Group();
  private readonly lids = new THREE.Group();
  private readonly balls: THREE.Mesh[] = [];
  private readonly room: THREE.MeshBasicMaterial;
  private readonly halo: THREE.SpriteMaterial;
  private readonly pool: THREE.MeshBasicMaterial;
  private readonly tint: THREE.Color;
  private readonly dim: THREE.Color;
  private readonly mixed = new THREE.Color();
  private hopAt = -10;
  private hopPower = 0;
  private landAt = -10;
  private spinAt = -10;
  private nextBlink: number;
  private blinkAt = -10;

  constructor(parts: Shared, color: string, private readonly seed: number) {
    const paint = new THREE.MeshStandardMaterial({ color, roughness: 0.78, metalness: 0 });
    const mesh = (geo: THREE.BufferGeometry, mat: THREE.Material, cast = true) => {
      const m = new THREE.Mesh(geo, mat);
      m.castShadow = cast;
      m.receiveShadow = true;
      this.body.add(m);
      return m;
    };
    this.tint = new THREE.Color(color).lerp(new THREE.Color("#ffffff"), 0.58);
    this.dim = new THREE.Color(color).lerp(new THREE.Color("#0b0c1c"), 0.72);
    this.nextBlink = 1 + seed * 3;

    mesh(parts.wall, paint);
    mesh(parts.frame, paint, false);
    mesh(parts.sill, paint).position.set(0, 0.52, 0.78);
    for (const x of [-0.55, 0.55]) {
      const foot = mesh(parts.foot, paint);
      foot.position.set(x, 0.0, 0.12);
      foot.scale.set(1, 0.82, 1.1);
    }

    this.room = new THREE.MeshBasicMaterial({ color: this.tint });
    const room = mesh(parts.room, this.room, false);
    room.position.z = 0.22;
    room.receiveShadow = false;

    const dark = new THREE.MeshStandardMaterial({ color: INK, roughness: 0.25 });
    const white = new THREE.MeshBasicMaterial({ color: "#ffffff" });
    const lidMat = new THREE.MeshBasicMaterial({ color: "#0d0e20" });
    for (const x of [-0.26, 0.26]) {
      const ball = new THREE.Mesh(parts.eye, dark);
      ball.position.set(x, 0, 0);
      const glint = new THREE.Mesh(parts.glint, white);
      glint.position.set(0.03, 0.045, 0.088);
      ball.add(glint);
      this.balls.push(ball);
      this.eyes.add(ball);
      const lid = new THREE.Mesh(parts.lid, lidMat);
      lid.position.set(x, 0, 0);
      lid.rotation.z = Math.PI;
      this.lids.add(lid);
    }
    this.eyes.position.set(0, 0.86, 0.42);
    this.lids.position.set(0, 0.84, 0.42);
    this.body.add(this.eyes, this.lids);

    this.halo = new THREE.SpriteMaterial({ map: parts.glow, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
    const halo = new THREE.Sprite(this.halo);
    halo.scale.set(3.6, 3.1, 1);
    halo.position.set(0, 1.05, 1.05);
    this.body.add(halo);

    this.pool = new THREE.MeshBasicMaterial({ map: parts.glow, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
    const pool = new THREE.Mesh(parts.pool, this.pool);
    pool.rotation.x = -Math.PI / 2;
    pool.scale.set(4.4, 4.2, 1);
    pool.position.set(0, -0.2, 1.5);
    this.group.add(pool);

    this.hit = new THREE.Mesh(parts.hit, new THREE.MeshBasicMaterial({ visible: false }));
    this.hit.position.y = 1.15;
    this.group.add(this.body, this.hit);
  }

  hop(time: number, power = 1): void {
    if (time - this.hopAt < 0.45) return;
    this.hopAt = time;
    this.hopPower = power;
  }

  spin(time: number): void {
    this.hop(time, 1.5);
    this.spinAt = time;
  }

  /** The fall and bounce that brings it onto the street. */
  drop(time: number): void {
    this.landAt = time;
  }

  /** Where a paper plane leaves or arrives. */
  mouth(out: THREE.Vector3): THREE.Vector3 {
    return this.group.localToWorld(out.set(0, 1.1, 0.95));
  }

  /** Just above the roof, following its hops. */
  roof(out: THREE.Vector3): THREE.Vector3 {
    return this.group.localToWorld(out.set(0, 2.58 * this.body.scale.y + this.body.position.y, 0));
  }

  update(s: HouseState): void {
    const t = s.time + this.seed * 7;
    let y = 0;
    let squash = s.moving ? Math.sin(t * 1.5) * 0.012 * (1 - s.lit) : 0;

    if (s.moving && s.lit > 0.4) {
      // Busy: a quick little bob, like typing.
      const beat = Math.abs(Math.sin(t * 5.2));
      y += beat * 0.045 * s.lit;
      squash += (0.5 - beat) * 0.03 * s.lit;
    }

    const hop = s.time - this.hopAt;
    if (hop >= 0 && hop < 0.95) {
      const p = this.hopPower;
      if (hop < 0.12) squash -= (hop / 0.12) * 0.16 * p;
      else if (hop < 0.62) {
        const k = (hop - 0.12) / 0.5;
        y += 4 * k * (1 - k) * 0.62 * p;
        squash += (0.5 - Math.abs(k - 0.5)) * 0.18 * p;
      } else {
        const k = (hop - 0.62) / 0.33;
        squash -= Math.sin(k * Math.PI * 2) * (1 - k) * 0.14 * p;
      }
    }

    const fall = s.time - this.landAt;
    if (fall < 0) y += 14;
    else if (fall < 1.1) {
      if (fall < 0.42) {
        const k = fall / 0.42;
        y += 9 * (1 - k * k);
        squash += 0.1;
      } else {
        const k = (fall - 0.42) / 0.68;
        squash -= Math.cos(k * Math.PI * 3) * (1 - k) * (1 - k) * 0.3;
        y += Math.max(0, Math.sin(k * Math.PI * 1.6)) * (1 - k) * 0.35;
      }
    }

    this.body.position.y = y;
    this.body.scale.set(1 - squash * 0.6, 1 + squash, 1 - squash * 0.6);
    const spin = s.time - this.spinAt;
    const k = Math.min(1, Math.max(0, spin / 0.72));
    this.body.rotation.y = s.lookX * 0.16 + (spin >= 0 && k < 1 ? (1 - Math.pow(1 - k, 3)) * Math.PI * 2 : 0);
    this.body.rotation.z = s.lookX * -0.025 * (0.4 + s.peek);

    // The light, with a slow breath while it works.
    const breath = s.moving ? 0.94 + 0.06 * Math.sin(t * 3.1) : 1;
    const wall = this.mixed.copy(this.tint).lerp(this.dim, Math.min(1, 0.18 + s.night * 0.95));
    this.room.color.copy(wall.lerp(LAMP, s.lit)).multiplyScalar(1 - (1 - breath) * s.lit);
    this.halo.opacity = s.lit * breath * (0.1 + s.night * 0.5);
    this.pool.opacity = s.lit * breath * s.night * 0.55;

    if (s.moving && s.time > this.nextBlink) {
      this.blinkAt = s.time;
      this.nextBlink = s.time + 2 + ((Math.sin(t * 12.9) + 1) / 2) * 3.5;
    }
    const blink = s.time - this.blinkAt;
    const shut = blink >= 0 && blink < 0.16 ? Math.sin((blink / 0.16) * Math.PI) : 0;
    const awake = Math.max(s.lit, s.peek);
    const open = s.awake || awake > 0.5;
    this.eyes.visible = open;
    this.lids.visible = !open;
    const working = s.lit * (1 - s.peek);
    this.eyes.position.x = s.lookX * 0.17 * (1 - working * 0.5) + (s.moving ? Math.sin(t * 2.3) * 0.05 * working : 0);
    this.eyes.position.y = 0.84 + Math.max(0, s.lookY) * 0.1 + s.peek * 0.22 - working * 0.03;
    for (const ball of this.balls) ball.scale.set(1 + s.peek * 0.16, (1.28 + s.peek * 0.2) * (1 - shut * 0.9), 0.6);
  }
}
