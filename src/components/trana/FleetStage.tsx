"use client";
/**
 * Studio-lit 3D view of one rented machine (React Three Fiber).
 * Models: compressed .glb files in /public/models (meshopt + WebP).
 * Hotspots sit on the model and open the matching evidence section.
 */
import { Component, Suspense, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import { Bounds, ContactShadows, Environment, Lightformer, OrbitControls, useGLTF } from "@react-three/drei";
import * as THREE from "three";
import type { MachineView } from "./client";
import { STATUS_META } from "./bits";
import { cn } from "@/lib/utils";
import { PROCEDURAL } from "./machineModels";

export type EvidenceSection = "vibration" | "contract" | "photo";

type Anchor = [number, number, number]; // fractions of the model's bounding box (x, y, z)
/** A GLB file (url) when the server has one; otherwise the licence-free model built in machineModels.ts. */
interface ModelSpec { url?: string; credit?: string; href?: string; anchors: Record<EvidenceSection, Anchor>; turn: number }

export const MODELS: Record<MachineView["type"], ModelSpec> = {
  scissor_lift: {
    url: "/models/scissor-lift.glb",
    credit: "Scissor lift model: NoXiou5 (Sketchfab Standard licence)",
    href: "https://sketchfab.com/3d-models/scissor-lift-2438e8f5612e43fca46747b0f50a56f6",
    anchors: { vibration: [0.55, 0.16, 1.0], photo: [0.12, 0.88, 0.55], contract: [0.88, 0.55, 0.5] },
    turn: -0.6,
  },
  dg_set: {
    url: "/models/generator.glb",
    credit: "Generator LP model: YoeriBervoets, CC BY 4.0",
    href: "https://sketchfab.com/3d-models/generator-lp-9127ac84a3c84d56be6e3993ed350eff",
    anchors: { vibration: [1.0, 0.35, 0.15], photo: [1.0, 0.72, 0.85], contract: [0.4, 1.0, 0.5] },
    turn: -0.5,
  },
  boom_lift: { anchors: { vibration: [0.3, 0.12, 1.0], photo: [0.25, 0.3, 0.9], contract: [0.85, 0.85, 0.5] }, turn: -0.5 },
  compressor: { anchors: { vibration: [0.4, 0.2, 1.0], photo: [0.7, 0.6, 1.0], contract: [0.3, 1.0, 0.5] }, turn: -0.55 },
  lighting_tower: { anchors: { vibration: [0.5, 0.12, 1.0], photo: [0.6, 0.2, 1.0], contract: [0.35, 0.95, 0.5] }, turn: -0.5 },
};

const STATUS_HEX: Record<MachineView["status"], string> = {
  working: "#16a34a", idle: "#f2780c", red: "#dc2626", offhired: "#a1a1aa", no_signal: "#71717a",
};

/** Catches a missing or broken model file so the page keeps working. */
class ModelBoundary extends Component<{ onError: () => void; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch() { this.props.onError(); }
  render() { return this.state.failed ? null : this.props.children; }
}

/** Where each hotspot sits: the machine group plus a local point, filled in once the model loads. */
type HotRef = { group: THREE.Group | null; points: Partial<Record<EvidenceSection, THREE.Vector3>> };

/** Calls back on every rendered frame so the parent can move the overlay buttons. */
function Projector({ onFrame }: { onFrame: (camera: THREE.Camera, w: number, h: number) => void }) {
  useFrame(({ camera, size }) => onFrame(camera, size.width, size.height));
  return null;
}

function StatusRing({ color, pulse }: { color: string; pulse: boolean }) {
  const ref = useRef<THREE.Mesh>(null);
  useFrame(({ clock }) => {
    if (!ref.current) return;
    const s = pulse ? 1 + 0.03 * Math.sin(clock.elapsedTime * 3) : 1;
    ref.current.scale.set(s, s, s);
  });
  return (
    <mesh ref={ref} rotation-x={-Math.PI / 2} position={[0, 0.005, 0]}>
      <ringGeometry args={[1.75, 1.81, 96]} />
      <meshBasicMaterial color={color} transparent opacity={0.55} />
    </mesh>
  );
}

type Register = (group: THREE.Group | null, points: HotRef["points"]) => void;

/** Does the server have this model file? Checked once per URL with a HEAD request (no 404 noise, no flash). */
const fileCheck = new Map<string, Promise<boolean>>();
function hasFile(url: string) {
  if (!fileCheck.has(url)) fileCheck.set(url, fetch(url, { method: "HEAD" }).then((r) => r.ok, () => false));
  return fileCheck.get(url)!;
}

/** Loads the GLB file. Throws (caught by ModelBoundary) when the file is not on the server. */
function GlbMachine({ spec, m, register }: { spec: ModelSpec; m: MachineView; register: Register }) {
  const { scene } = useGLTF(spec.url!, false, true);
  return <Machine source={scene} spec={spec} m={m} register={register} />;
}

/** The licence-free model drawn in code: always available. */
function DrawnMachine({ spec, m, register }: { spec: ModelSpec; m: MachineView; register: Register }) {
  const source = useMemo(() => PROCEDURAL[m.type](), [m.type]);
  return <Machine source={source} spec={spec} m={m} register={register} />;
}

function Machine({ source, spec, m, register }: { source: THREE.Object3D; spec: ModelSpec; m: MachineView; register: Register }) {
  const { object, box } = useMemo(() => {
    const object = source.clone(true);
    object.traverse((o) => { const mesh = o as THREE.Mesh; if (mesh.isMesh) { mesh.castShadow = true; mesh.receiveShadow = true; } });
    // Normalise: largest side 3.2 units, centred on x/z, standing on y = 0.
    let b = new THREE.Box3().setFromObject(object);
    const size = b.getSize(new THREE.Vector3());
    object.scale.setScalar(3.2 / Math.max(size.x, size.y, size.z));
    b = new THREE.Box3().setFromObject(object);
    const c = b.getCenter(new THREE.Vector3());
    object.position.set(-c.x, -b.min.y, -c.z);
    return { object, box: new THREE.Box3().setFromObject(object) };
  }, [source]);
  const at = (a: Anchor) => new THREE.Vector3(
    THREE.MathUtils.lerp(box.min.x, box.max.x, a[0]),
    THREE.MathUtils.lerp(box.min.y, box.max.y, a[1]),
    THREE.MathUtils.lerp(box.min.z, box.max.z, a[2]),
  );
  const setGroup = (g: THREE.Group | null) => register(g, { vibration: at(spec.anchors.vibration), photo: at(spec.anchors.photo), contract: at(spec.anchors.contract) });
  return (
    <group rotation-y={spec.turn} ref={setGroup}>
      {/* Only the machine is framed; the hotspots and floor ring are not. */}
      <Bounds fit clip observe margin={1.45}>
        <primitive object={object} />
      </Bounds>
      <StatusRing color={STATUS_HEX[m.status]} pulse={m.status === "working"} />
    </group>
  );
}

export function FleetStage({ m, photoReading, onHotspot, className }: { m: MachineView; photoReading: string; onHotspot: (s: EvidenceSection) => void; className?: string }) {
  const spec = MODELS[m.type];
  const hot = useRef<HotRef>({ group: null, points: {} });
  const [failed, setFailed] = useState<string | null>(null);
  const [present, setPresent] = useState<Record<string, boolean>>({});
  useEffect(() => {
    const url = spec.url;
    if (!url || url in present) return;
    let live = true;
    void hasFile(url).then((ok) => { if (live) setPresent((p) => ({ ...p, [url]: ok })); });
    return () => { live = false; };
  }, [spec.url, present]);
  const els = useRef<Partial<Record<EvidenceSection, HTMLElement | null>>>({});
  const tmp = useMemo(() => new THREE.Vector3(), []);
  const register = useCallback((group: THREE.Group | null, points: HotRef["points"]) => { hot.current = { group, points }; }, []);
  const onFrame = useCallback((camera: THREE.Camera, w: number, h: number) => {
    const { group, points } = hot.current;
    if (!group) return;
    for (const [k, local] of Object.entries(points) as [EvidenceSection, THREE.Vector3][]) {
      const el = els.current[k];
      if (!el) continue;
      tmp.copy(local);
      group.localToWorld(tmp);
      tmp.project(camera);
      el.style.transform = `translate(${((tmp.x + 1) / 2) * w}px, ${((1 - tmp.y) / 2) * h}px) translate(-8px, -50%)`;
      el.style.opacity = tmp.z < 1 ? "1" : "0";
    }
  }, [tmp]);
  const statusColor = STATUS_HEX[m.status];
  const vib = m.status === "working" ? "Working (foreman log)" : m.status === "no_signal" ? "Awaiting voice update" : m.status === "offhired" ? "Off-hired" : `Idle ${m.idle_days} d`;
  const hotspots = [
    { section: "vibration" as const, label: "Foreman", value: vib, color: statusColor },
    { section: "photo" as const, label: "Hour meter", value: photoReading, color: "#141414" },
    { section: "contract" as const, label: "Contract", value: `₹${Math.round(m.day_rate).toLocaleString("en-IN")}/day`, color: "#141414" },
  ];
  // Use the GLB file when the server has it; otherwise (or if it fails to load) the drawn model.
  const checked = !spec.url || spec.url in present;
  const useFile = !!spec.url && present[spec.url] === true && failed !== spec.url;
  return (
    <div className={cn("relative", className)}>
      <Canvas shadows dpr={[1, 2]} camera={{ position: [5.5, 3.4, 6.5], fov: 30 }} frameloop={m.status === "working" ? "always" : "demand"} gl={{ antialias: true }}>
        <ambientLight intensity={0.35} />
        <directionalLight position={[4, 7, 5]} intensity={1.4} castShadow shadow-mapSize={[1024, 1024]} />
        {/* Studio light panels, built locally (no HDR download). */}
        <Environment resolution={256}>
          <Lightformer form="rect" intensity={2.2} position={[0, 5, -6]} scale={[10, 4, 1]} />
          <Lightformer form="rect" intensity={1.4} position={[-6, 2, 1]} rotation-y={Math.PI / 2} scale={[8, 3, 1]} />
          <Lightformer form="rect" intensity={1.0} position={[6, 2, 1]} rotation-y={-Math.PI / 2} scale={[8, 3, 1]} />
          <Lightformer form="circle" intensity={1.6} position={[0, 6, 2]} rotation-x={Math.PI / 2} scale={3} />
        </Environment>
        {!checked ? null : useFile ? (
          <ModelBoundary key={spec.url} onError={() => setFailed(spec.url!)}>
            <Suspense fallback={null}>
              <GlbMachine key={m.id} spec={spec} m={m} register={register} />
            </Suspense>
          </ModelBoundary>
        ) : (
          <DrawnMachine key={`${m.id}-drawn`} spec={spec} m={m} register={register} />
        )}
        <ContactShadows position={[0, 0, 0]} opacity={0.35} scale={9} blur={2.4} far={4} />
        <OrbitControls makeDefault enablePan={false} enableZoom={false} minPolarAngle={0.6} maxPolarAngle={Math.PI / 2.05} />
        <Projector onFrame={onFrame} />
      </Canvas>
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        {hotspots.map((h) => (
          <button
            key={`${m.id}-${h.section}`}
            ref={(el) => { els.current[h.section] = el; }}
            onClick={() => onHotspot(h.section)}
            aria-label={`${h.label}: ${h.value}`}
            style={{ opacity: 0 }}
            className="group pointer-events-auto absolute top-0 left-0 flex items-center gap-2 whitespace-nowrap transition-opacity duration-200"
          >
            <span className="relative grid size-4 place-items-center">
              <span className="absolute inset-0 rounded-full opacity-30" style={{ background: h.color }} />
              <span className="size-2 rounded-full ring-2 ring-white" style={{ background: h.color }} />
            </span>
            <span className="rounded-full bg-white px-2.5 py-1 text-[11px] leading-none text-zinc-800 shadow-[var(--shadow-float)] group-hover:shadow-[var(--shadow-border-hover)]">
              <span className="text-zinc-500">{h.label}</span> <span className="font-semibold">{h.value}</span>
            </span>
          </button>
        ))}
      </div>
      {useFile && spec.href
        ? <a href={spec.href} target="_blank" rel="noreferrer" className="absolute right-3 bottom-2 text-[10px] text-zinc-400 hover:text-zinc-600">{spec.credit}</a>
        : <span className="absolute right-3 bottom-2 text-[10px] text-zinc-400">Model drawn by Trana (no licence needed)</span>}
      <span className="sr-only">{STATUS_META[m.status].label}</span>
    </div>
  );
}

useGLTF.preload("/models/generator.glb", false, true);
