import * as THREE from "three";
import { skyAt } from "./sky";
import { House, sharedParts } from "./house";

// The Today page's street, drawn with three.js: one house for each bot. TodaySky.tsx owns the DOM and what the bots are
// doing; this owns everything inside the canvas.

interface Plane {
  mesh: THREE.Group;
  from: THREE.Vector3;
  to: THREE.Vector3;
  start: number;
  life: number;
  lift: number;
  landing: House | null;
}

export interface StreetHouse {
  id: string;
  color: string;
}

export interface StreetBot {
  working: boolean;
  waiting: boolean;
}

export interface Anchor {
  id: string;
  x: number;
  y: number;
}

export interface StreetScene {
  /** Draws one frame. `moving` is false for people who prefer reduced motion. */
  frame(time: number, hour: number, moving: boolean, bots: readonly StreetBot[], awake: boolean): void;
  /** The whole canvas, and how much of its foot the houses stand in. */
  resize(width: number, height: number, stage: number): void;
  pointer(x: number, y: number): string | null;
  leave(): void;
  click(time: number): void;
  /** The point above each roof, in canvas pixels. */
  anchors(): Anchor[];
  dispose(): void;
}

const PAPER = "#fffdf6";

function paperPlane(): THREE.Group {
  const geo = new THREE.BufferGeometry();
  // nose, left wing, right wing, keel, tail
  const v = new Float32Array([
    0, 0, 0.42, -0.24, 0.07, -0.3, -0.03, 0.02, -0.3,
    0, 0, 0.42, 0.03, 0.02, -0.3, 0.24, 0.07, -0.3,
    0, 0, 0.42, -0.04, 0.02, -0.3, 0, -0.13, -0.3,
    0, 0, 0.42, 0, -0.13, -0.3, 0.04, 0.02, -0.3,
  ]);
  geo.setAttribute("position", new THREE.BufferAttribute(v, 3));
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: PAPER, side: THREE.DoubleSide, flatShading: true, roughness: 0.9, emissive: PAPER, emissiveIntensity: 0.18 }));
  mesh.castShadow = true;
  const group = new THREE.Group();
  group.add(mesh);
  return group;
}

export function createStreet(canvas: HTMLCanvasElement, street: readonly StreetHouse[]): StreetScene {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.setClearColor(0x000000, 0);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(13, 1, 1, 220);
  const ambient = new THREE.HemisphereLight("#ffffff", "#cfc8ba", 2.1);
  const sun = new THREE.DirectionalLight("#ffffff", 2.0);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.radius = 9;
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.04;
  Object.assign(sun.shadow.camera, { left: -13, right: 13, top: 9, bottom: -7, near: 1, far: 60 });
  scene.add(ambient, sun, sun.target);

  const floor = new THREE.Mesh(new THREE.PlaneGeometry(120, 60), new THREE.ShadowMaterial({ color: "#1b1a3a", opacity: 0.2 }));
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -0.22;
  floor.receiveShadow = true;
  scene.add(floor);

  // The sun by day and the moon by night, on one arc behind the street.
  const disc = new THREE.Mesh(new THREE.CircleGeometry(1, 64), new THREE.MeshBasicMaterial({ color: "#ffe3a1", transparent: true, depthWrite: false }));
  disc.renderOrder = -2;
  scene.add(disc);

  const starAt = new Float32Array(160 * 3);
  for (let i = 0; i < 160; i++) {
    const r = (n: number) => {
      const x = Math.sin(i * 127.1 + n * 311.7) * 43758.5453;
      return x - Math.floor(x);
    };
    starAt.set([(r(1) - 0.5) * 60, 1 + r(2) * 26, -18 - r(3) * 6], i * 3);
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute("position", new THREE.BufferAttribute(starAt, 3));
  const starMat = new THREE.PointsMaterial({ color: "#ffffff", size: 2.2, sizeAttenuation: false, transparent: true, opacity: 0, depthWrite: false });
  const stars = new THREE.Points(starGeo, starMat);
  stars.renderOrder = -3;
  scene.add(stars);

  const parts = sharedParts();
  const houses = street.map((look, i) => {
    const house = new House(parts, look.color, (i * 0.37) % 1);
    scene.add(house.group);
    return house;
  });
  const lit = street.map(() => 0);
  const was: Array<boolean | null> = street.map(() => null);
  const peek = street.map(() => 0);
  const look = street.map(() => new THREE.Vector2());

  let width = 1;
  let height = 1;
  let stage = 1;
  let hovered = -1;
  let dropped = false;
  let last = 0;
  const cursor = new THREE.Vector2(0, 0.2);
  let cursorIn = false;
  const ray = new THREE.Raycaster();
  const planes: Plane[] = [];
  const spare: THREE.Group[] = [];
  const scratch = new THREE.Vector3();
  const ahead = new THREE.Vector3();

  function launch(from: House, to: House | null, time: number): void {
    const mesh = spare.pop() ?? paperPlane();
    scene.add(mesh);
    const start = from.mouth(new THREE.Vector3());
    // No house to land on: out of the street, toward the person watching.
    const end = to ? to.mouth(new THREE.Vector3()) : new THREE.Vector3(start.x * 0.4 + (start.x > 0 ? -3 : 3), 7.5, 17);
    planes.push({ mesh, from: start, to: end, start: time, life: to ? 1.5 + start.distanceTo(end) * 0.07 : 1.9, lift: to ? 1.7 + start.distanceTo(end) * 0.13 : 1.4, landing: to });
  }

  function along(p: Plane, k: number, out: THREE.Vector3): THREE.Vector3 {
    out.lerpVectors(p.from, p.to, k);
    out.y += 4 * k * (1 - k) * p.lift;
    out.z += Math.sin(k * Math.PI) * 1.5;
    if (p.landing) out.x += Math.sin(k * Math.PI * 2) * 0.35;
    return out;
  }

  function layout(): void {
    const gap = 2.9;
    houses.forEach((house, i) => {
      const col = i - (houses.length - 1) / 2;
      house.group.position.set(col * gap, 0, -col * col * 0.12);
      house.group.rotation.y = -col * 0.04;
    });
    const aspect = width / stage;
    camera.aspect = aspect;
    const half = THREE.MathUtils.degToRad(camera.fov / 2);
    const need = Math.max(5, houses.length) * gap + 1.6;
    const tall = 4.1;
    const dist = Math.max(need / 2 / (Math.tan(half) * aspect), tall / 2 / Math.tan(half));
    const look = 1.6;
    camera.position.set(0, look + dist * 0.12, dist);
    camera.lookAt(0, look, 0);
    camera.setViewOffset(width, stage, 0, stage - height, width, height);
    camera.updateProjectionMatrix();
  }

  function frame(time: number, hour: number, moving: boolean, bots: readonly StreetBot[], awake: boolean): void {
    const dt = Math.min(0.05, Math.max(0, time - last));
    last = time;
    if (!dropped) {
      dropped = true;
      houses.forEach((h, i) => h.drop(moving ? time + 0.25 + ((i * 2) % houses.length) * 0.12 : time - 10));
    }
    const sky = skyAt(hour);
    const day = 1 - sky.night;

    ambient.intensity = 0.5 + day * 1.75;
    ambient.color.set("#8d93ff").lerp(new THREE.Color("#ffffff"), day);
    ambient.groundColor.set("#1f1c4a").lerp(new THREE.Color("#d8cfbf"), day);
    sun.intensity = 0.35 + day * 1.75;
    const gold = Math.max(0, 1 - Math.abs(hour - 17) / 1.8) + Math.max(0, 1 - Math.abs(hour - 7.2) / 1.2);
    sun.color.set("#9aa4ff").lerp(new THREE.Color("#ffffff"), day).lerp(new THREE.Color("#ffb070"), Math.min(0.75, gold));
    const swing = ((hour - 12) / 6.5) * 1.05;
    sun.position.set(Math.sin(swing) * 13, 7 + Math.cos(swing) * 8, 9);
    (floor.material as THREE.ShadowMaterial).opacity = 0.1 + day * 0.1;

    const daylight = hour > 6.3 && hour < 18.1;
    const arc = daylight ? (hour - 6.3) / 11.8 : hour >= 18.1 ? 0.12 + (hour - 18.1) / 6 : 0.62 + (hour - 5.5) / 2.2;
    const reach = (width / stage) * 3.6;
    const peakY = 2.6 + (height / stage) * 2.2;
    disc.position.set((arc - 0.5) * 2 * reach, -0.6 + Math.sin(Math.min(1, Math.max(0, arc)) * Math.PI) * (daylight ? peakY : 3.1), -12);
    disc.scale.setScalar(daylight ? 1.15 : 0.8);
    const discMat = disc.material as THREE.MeshBasicMaterial;
    discMat.color.set(daylight ? (gold > 0.2 ? "#ffb066" : "#ffd98a") : "#f4f1ff");
    discMat.opacity = daylight ? 0.2 + Math.min(0.75, gold * 0.75) : sky.night * 0.95;
    starMat.opacity = Math.max(0, (sky.night - 0.35) / 0.65) * (moving ? 0.5 + Math.sin(time * 1.7) * 0.12 : 0.5);

    const ease = (rate: number) => 1 - Math.exp(-dt * rate);
    houses.forEach((house, i) => {
      const { working, waiting } = bots[i] ?? { working: false, waiting: false };
      if (moving && was[i] !== null && working !== was[i]) {
        if (working) house.hop(time, 0.8);
        else {
          // Finished: a happy spin, and the work goes out to the person.
          house.spin(time);
          launch(house, null, time);
        }
      }
      was[i] = working;
      if (moving && waiting && Math.floor((time + i) / 3.4) !== Math.floor((time + i - dt) / 3.4)) house.hop(time, 0.7);
      lit[i]! += ((working || waiting ? 1 : 0) - lit[i]!) * (moving ? ease(working ? 7 : 4) : 1);
      peek[i]! += ((i === hovered || waiting ? 1 : 0) - peek[i]!) * (moving ? ease(11) : 1);
      scratch.copy(house.group.position).setY(1.1).project(camera);
      const tx = cursorIn ? THREE.MathUtils.clamp((cursor.x - scratch.x) * 1.5, -1, 1) : moving ? Math.sin(time * 0.35 + i) * 0.35 : 0;
      const ty = cursorIn ? THREE.MathUtils.clamp((cursor.y - scratch.y) * 1.2, -1, 1) : 0;
      look[i]!.x += (tx - look[i]!.x) * (moving ? ease(8) : 1);
      look[i]!.y += (ty - look[i]!.y) * (moving ? ease(8) : 1);
      house.update({ lit: lit[i]!, night: sky.night, lookX: look[i]!.x, lookY: look[i]!.y, peek: peek[i]!, awake, time, moving });
    });

    for (let i = planes.length - 1; i >= 0; i--) {
      const p = planes[i]!;
      const k = (time - p.start) / p.life;
      if (k >= 1) {
        p.landing?.hop(time, 0.45);
        scene.remove(p.mesh);
        spare.push(p.mesh);
        planes.splice(i, 1);
        continue;
      }
      const eased = k < 0.5 ? 2 * k * k : 1 - 2 * (1 - k) * (1 - k);
      along(p, p.landing ? eased : k * k, p.mesh.position);
      along(p, Math.min(1, (p.landing ? eased : k * k) + 0.02), ahead);
      p.mesh.lookAt(ahead);
      p.mesh.rotateZ(Math.sin(k * Math.PI * 3) * 0.5);
      const grow = Math.min(1, k * 8) * (p.landing ? Math.min(1, (1 - k) * 8) : 1);
      p.mesh.scale.setScalar(Math.max(0.001, grow) * 0.95);
    }
    renderer.render(scene, camera);
  }

  return {
    frame,
    resize(w, h, s) {
      width = Math.max(1, w);
      height = Math.max(1, h);
      stage = Math.max(1, Math.min(height, s));
      renderer.setSize(width, height, false);
      layout();
    },
    pointer(x, y) {
      cursor.set((x / width) * 2 - 1, 1 - (y / height) * 2);
      cursorIn = true;
      hovered = -1;
      if (y >= 0 && y <= height && x >= 0 && x <= width) {
        ray.setFromCamera(cursor, camera);
        const found = ray.intersectObjects(houses.map((h) => h.hit), false)[0];
        if (found) hovered = houses.findIndex((h) => h.hit === found.object);
      }
      return hovered >= 0 ? street[hovered]!.id : null;
    },
    leave() {
      cursorIn = false;
      hovered = -1;
    },
    click(time) {
      if (hovered < 0) return;
      houses[hovered]!.spin(time);
      houses.forEach((house, i) => {
        const near = Math.abs(i - hovered);
        if (near > 0) setTimeout(() => house.hop(last, 0.75 / near + 0.15), near * 90);
      });
    },
    anchors() {
      return houses.map((house, i) => {
        house.roof(scratch).project(camera);
        return { id: street[i]!.id, x: ((scratch.x + 1) / 2) * width, y: ((1 - scratch.y) / 2) * height };
      });
    },
    dispose() {
      scene.traverse((o) => {
        const m = o as THREE.Mesh;
        m.geometry?.dispose();
        const mat = m.material as THREE.Material | undefined;
        if (mat && !Array.isArray(mat)) mat.dispose();
      });
      parts.glow.dispose();
      renderer.dispose();
    },
  };
}
