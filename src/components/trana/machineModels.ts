import * as THREE from "three";
import type { MachineView } from "./client";

/**
 * Licence-free 3D models, built in code from simple shapes, so every machine type always has a model
 * on any server. (The Sketchfab scissor-lift file cannot be redistributed, so it is not deployed.)
 * Units are roughly metres; FleetStage scales each model to the same size.
 */

const mat = (color: string, o: Partial<THREE.MeshStandardMaterialParameters> = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness: 0.55, metalness: 0.15, ...o });

const C = {
  orange: mat("#ef6c1a"),
  yellow: mat("#f2b705"),
  dark: mat("#2b2d30", { roughness: 0.7 }),
  steel: mat("#8a9099", { metalness: 0.6, roughness: 0.35 }),
  tyre: mat("#151515", { roughness: 0.9 }),
  rim: mat("#c9ccd1", { metalness: 0.5 }),
  glass: mat("#d9ecff", { emissive: new THREE.Color("#fff6d6"), emissiveIntensity: 0.9, roughness: 0.2 }),
  white: mat("#eef0f2"),
  green: mat("#2f7d4f"),
};

function box(w: number, h: number, d: number, m: THREE.Material, x = 0, y = 0, z = 0) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
  mesh.position.set(x, y, z);
  return mesh;
}
function cyl(r: number, h: number, m: THREE.Material, x = 0, y = 0, z = 0, axis: "x" | "y" | "z" = "y", seg = 28) {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, seg), m);
  mesh.position.set(x, y, z);
  if (axis === "x") mesh.rotation.z = Math.PI / 2;
  if (axis === "z") mesh.rotation.x = Math.PI / 2;
  return mesh;
}
function wheel(r: number, w: number, x: number, z: number) {
  const g = new THREE.Group();
  g.add(cyl(r, w, C.tyre, 0, 0, 0, "z"), cyl(r * 0.55, w + 0.01, C.rim, 0, 0, 0, "z"));
  g.position.set(x, r, z);
  return g;
}
/** A bar from point a to point b (square section). */
function bar(a: THREE.Vector3, b: THREE.Vector3, t: number, m: THREE.Material) {
  const len = a.distanceTo(b);
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(len, t, t), m);
  mesh.position.copy(a.clone().add(b).multiplyScalar(0.5));
  mesh.rotation.z = Math.atan2(b.y - a.y, b.x - a.x);
  return mesh;
}
function rails(g: THREE.Group, w: number, d: number, y: number, h: number) {
  const post = 0.045;
  for (const x of [-w / 2, 0, w / 2]) for (const z of [-d / 2, d / 2]) g.add(box(post, h, post, C.yellow, x, y + h / 2, z));
  for (const z of [-d / 2, d / 2]) { g.add(box(w, post, post, C.yellow, 0, y + h, z)); g.add(box(w, post, post, C.yellow, 0, y + h * 0.5, z)); }
  for (const x of [-w / 2, w / 2]) { g.add(box(post, post, d, C.yellow, x, y + h, 0)); g.add(box(post, post, d, C.yellow, x, y + h * 0.5, 0)); }
}

function scissorLift() {
  const g = new THREE.Group();
  const L = 2.3, W = 1.1;
  g.add(box(L, 0.32, W, C.dark, 0, 0.42, 0));
  g.add(box(L * 0.92, 0.06, W * 0.96, C.orange, 0, 0.61, 0));
  for (const x of [-L / 2 + 0.35, L / 2 - 0.35]) for (const z of [-W / 2 - 0.02, W / 2 + 0.02]) g.add(wheel(0.24, 0.2, x, z));
  // Three levels of crossed scissor arms on each side.
  const levels = 3, rise = 0.6, arm = L * 0.9, base = 0.66;
  for (const z of [-W / 2 + 0.08, W / 2 - 0.08]) {
    for (let i = 0; i < levels; i++) {
      const y0 = base + i * rise, y1 = y0 + rise;
      g.add(bar(new THREE.Vector3(-arm / 2, y0, z), new THREE.Vector3(arm / 2, y1, z), 0.09, C.orange));
      g.add(bar(new THREE.Vector3(-arm / 2, y1, z), new THREE.Vector3(arm / 2, y0, z), 0.09, C.orange));
      g.add(cyl(0.05, 0.12, C.steel, 0, y0 + rise / 2, z, "z"));
    }
  }
  for (let i = 0; i <= levels; i++) g.add(cyl(0.035, W - 0.16, C.steel, -arm / 2, base + i * rise, 0, "z"));
  const top = base + levels * rise;
  g.add(box(L * 1.05, 0.14, W * 1.08, C.orange, 0, top + 0.07, 0));
  rails(g, L * 1.0, W * 1.02, top + 0.14, 1.0);
  g.add(box(0.28, 0.32, 0.2, C.dark, L / 2 - 0.3, top + 0.55, 0));
  return g;
}

function boomLift() {
  const g = new THREE.Group();
  g.add(box(2.4, 0.4, 1.4, C.dark, 0, 0.55, 0));
  for (const x of [-0.85, 0.85]) for (const z of [-0.78, 0.78]) g.add(wheel(0.36, 0.3, x, z));
  g.add(cyl(0.55, 0.35, C.orange, -0.2, 0.93, 0));
  g.add(box(1.3, 0.6, 1.1, C.orange, -0.35, 1.4, 0));
  g.add(box(0.5, 0.5, 1.0, C.dark, -1.1, 1.35, 0)); // counterweight
  const a = new THREE.Vector3(0.1, 1.7, 0), b = new THREE.Vector3(2.0, 3.6, 0), c = new THREE.Vector3(3.1, 4.4, 0);
  g.add(bar(a, b, 0.26, C.orange));
  g.add(bar(b, c, 0.2, C.steel));
  g.add(box(0.08, 0.5, 0.08, C.steel, c.x, c.y - 0.25, 0));
  const basket = new THREE.Group();
  basket.add(box(0.9, 0.08, 0.75, C.orange, 0, 0, 0));
  rails(basket, 0.9, 0.75, 0.04, 0.95);
  basket.position.set(c.x + 0.25, c.y - 0.5, 0);
  g.add(basket);
  return g;
}

function compressor() {
  const g = new THREE.Group();
  g.add(box(2.2, 1.05, 1.15, C.yellow, 0, 1.0, 0));
  g.add(box(2.24, 0.06, 1.19, C.dark, 0, 1.55, 0));
  for (let i = 0; i < 8; i++) g.add(box(0.02, 0.5, 0.9, C.dark, -0.7 + i * 0.09, 1.0, 0.59));
  g.add(box(0.5, 0.35, 0.02, C.white, 0.6, 1.15, 0.585));
  g.add(cyl(0.06, 0.35, C.dark, 0.7, 1.75, -0.25));
  for (const z of [-0.68, 0.68]) g.add(wheel(0.36, 0.24, 0, z));
  g.add(box(2.0, 0.12, 0.9, C.dark, 0, 0.5, 0));
  g.add(bar(new THREE.Vector3(1.0, 0.55, 0), new THREE.Vector3(2.0, 0.45, 0), 0.08, C.dark));
  g.add(cyl(0.08, 0.06, C.steel, 2.05, 0.45, 0));
  g.add(cyl(0.04, 0.45, C.steel, -1.0, 0.25, 0));
  return g;
}

function lightingTower() {
  const g = new THREE.Group();
  g.add(box(1.8, 0.9, 1.1, C.yellow, 0, 0.95, 0));
  g.add(box(1.84, 0.05, 1.14, C.dark, 0, 1.42, 0));
  for (const z of [-0.65, 0.65]) g.add(wheel(0.32, 0.22, 0, z));
  g.add(bar(new THREE.Vector3(0.8, 0.6, 0), new THREE.Vector3(1.7, 0.45, 0), 0.07, C.dark));
  for (const [x, z] of [[-0.75, -0.75], [-0.75, 0.75], [0.75, -0.75], [0.75, 0.75]] as const) g.add(box(0.06, 0.06, Math.abs(z) * 0.9, C.dark, x, 0.4, z / 2));
  g.add(cyl(0.09, 3.6, C.steel, -0.5, 3.2, 0));
  g.add(cyl(0.06, 1.0, C.steel, -0.5, 5.0, 0));
  const head = new THREE.Group();
  head.add(box(1.3, 0.08, 0.1, C.dark, 0, 0, 0));
  for (const x of [-0.45, -0.15, 0.15, 0.45]) {
    head.add(box(0.26, 0.3, 0.16, C.dark, x, 0.2, 0));
    head.add(box(0.22, 0.24, 0.02, C.glass, x, 0.2, 0.09));
  }
  head.position.set(-0.5, 5.4, 0);
  g.add(head);
  return g;
}

function dgSet() {
  const g = new THREE.Group();
  g.add(box(2.8, 1.5, 1.2, C.green, 0, 1.0, 0));
  g.add(box(2.9, 0.18, 1.3, C.dark, 0, 0.16, 0));
  for (let i = 0; i < 10; i++) g.add(box(0.02, 0.8, 0.02, C.dark, -1.2 + i * 0.09, 1.05, 0.61));
  g.add(box(0.55, 0.4, 0.02, C.white, 0.9, 1.2, 0.605));
  g.add(cyl(0.08, 0.5, C.steel, 0.9, 2.0, -0.3));
  return g;
}

export const PROCEDURAL: Record<MachineView["type"], () => THREE.Group> = {
  scissor_lift: scissorLift,
  boom_lift: boomLift,
  compressor,
  lighting_tower: lightingTower,
  dg_set: dgSet,
};
