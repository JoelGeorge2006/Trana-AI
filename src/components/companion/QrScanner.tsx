"use client";
import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";

interface Detected { rawValue: string }
interface BarcodeDetectorLike { detect(src: CanvasImageSource): Promise<Detected[]> }
type BarcodeDetectorCtor = new (opts: { formats: string[] }) => BarcodeDetectorLike;

/** Reads a machine QR sticker. The sticker holds a link like https://…/app?m=SL-07. */
export function QrScanner({ fleet, onFound, onClose }: { fleet: string[]; onFound: (id: string) => void; onClose: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [msg, setMsg] = useState("Point the camera at the QR sticker on the tag.");

  useEffect(() => {
    let stream: MediaStream | null = null;
    let raf = 0;
    let stopped = false;
    const BD = (window as unknown as { BarcodeDetector?: BarcodeDetectorCtor }).BarcodeDetector;
    (async () => {
      if (!BD) { setMsg("This browser cannot read QR codes. Scan the sticker with the phone camera instead; it opens the machine directly."); return; }
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false });
        if (stopped || !video.current) return;
        video.current.srcObject = stream;
        await video.current.play();
        const det = new BD({ formats: ["qr_code"] });
        const loop = async () => {
          if (stopped || !video.current) return;
          try {
            const codes = await det.detect(video.current);
            for (const c of codes) {
              const raw = c.rawValue;
              let id: string | null = null;
              try { id = new URL(raw).searchParams.get("m"); } catch { id = raw.trim().toUpperCase(); }
              if (id && fleet.includes(id)) { navigator.vibrate?.(40); onFound(id); return; }
              setMsg(`This QR code is not a Trana machine tag (${raw.slice(0, 40)}).`);
            }
          } catch { /* frame not ready */ }
          raf = requestAnimationFrame(loop);
        };
        loop();
      } catch {
        setMsg("Camera permission is off. Allow the camera, or scan with the phone camera app.");
      }
    })();
    return () => { stopped = true; cancelAnimationFrame(raf); stream?.getTracks().forEach((t) => t.stop()); };
  }, [fleet, onFound]);

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-black" role="dialog" aria-label="Scan machine QR code">
      <video ref={video} className="h-full w-full object-cover" playsInline muted />
      <div className="pointer-events-none absolute inset-0 grid place-items-center">
        <div className="size-64 rounded-[28px] border-2 border-white/80 shadow-[0_0_0_9999px_rgba(0,0,0,0.45)]" />
      </div>
      <p className="absolute inset-x-6 bottom-28 text-center text-[14px] text-white">{msg}</p>
      <button onClick={onClose} className="press absolute bottom-8 left-1/2 grid size-14 -translate-x-1/2 place-items-center rounded-full bg-white text-ink" aria-label="Close scanner">
        <X className="size-6" />
      </button>
    </div>
  );
}
