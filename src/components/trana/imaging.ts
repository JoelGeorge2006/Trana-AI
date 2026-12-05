"use client";
/** Downscale a photo to ≤1600 px JPEG data URL so uploads stay small on site mobile data. */
export async function fileToDataUrl(file: File, max = 1600): Promise<string> {
  const bmp = await createImageBitmap(file);
  const s = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const c = document.createElement("canvas");
  c.width = Math.round(bmp.width * s);
  c.height = Math.round(bmp.height * s);
  c.getContext("2d")!.drawImage(bmp, 0, 0, c.width, c.height);
  return c.toDataURL("image/jpeg", 0.85);
}

/**
 * Renders a SYNTHETIC hour-meter image for testing the vision pipeline without a
 * physical machine. Uploads made this way are flagged synthetic everywhere.
 */
export function syntheticMeter(reading: number): string {
  const c = document.createElement("canvas");
  c.width = 900; c.height = 600;
  const g = c.getContext("2d")!;
  const grd = g.createLinearGradient(0, 0, 900, 600);
  grd.addColorStop(0, "#d6d3cc"); grd.addColorStop(1, "#a8a49a");
  g.fillStyle = grd; g.fillRect(0, 0, 900, 600);
  g.fillStyle = "#1c1c1c"; g.beginPath(); g.roundRect(140, 170, 620, 260, 28); g.fill();
  g.fillStyle = "#e8e4d8"; g.font = "600 28px system-ui"; g.textAlign = "center"; g.fillText("HOURS", 450, 220);
  const digits = reading.toFixed(1).replace(".", "").padStart(6, "0").slice(-6).split("");
  digits.forEach((d, i) => {
    const x = 190 + i * 88;
    g.fillStyle = i === 5 ? "#b91c1c" : "#f4f1e8"; g.fillRect(x, 250, 76, 120);
    g.fillStyle = i === 5 ? "#fff" : "#111"; g.font = "bold 92px ui-monospace, monospace"; g.fillText(d, x + 38, 345);
  });
  g.fillStyle = "#111"; g.font = "14px system-ui"; g.fillText("SYNTHETIC TEST IMAGE — Trana AI", 450, 560);
  return c.toDataURL("image/jpeg", 0.9);
}
