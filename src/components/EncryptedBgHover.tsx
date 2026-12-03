"use client";

import { useCallback, useEffect, useRef } from "react";

const CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
const CELL_W = 13;
const CELL_H = 16;
const BASE_RADIUS = 210;

function cellHash(col: number, row: number): number {
  const n = Math.sin(col * 127.1 + row * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

export function EncryptedBgHover() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const lastDrawRef = useRef(0);

  const clearCanvas = useCallback(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
  }, []);

  const drawScattered = useCallback((clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;

    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.font = "500 11px ui-monospace, SFMono-Regular, Menlo, monospace";
    ctx.textBaseline = "top";

    const maxReach = BASE_RADIUS * 1.45;
    const minCol = Math.max(0, Math.floor((clientX - maxReach) / CELL_W));
    const maxCol = Math.min(
      Math.ceil(canvas.width / CELL_W),
      Math.ceil((clientX + maxReach) / CELL_W)
    );
    const minRow = Math.max(0, Math.floor((clientY - maxReach) / CELL_H));
    const maxRow = Math.min(
      Math.ceil(canvas.height / CELL_H),
      Math.ceil((clientY + maxReach) / CELL_H)
    );

    for (let row = minRow; row <= maxRow; row += 1) {
      const y = row * CELL_H;
      for (let col = minCol; col <= maxCol; col += 1) {
        const x = col * CELL_W;
        const dx = x - clientX;
        const dy = y - clientY;
        const dist = Math.hypot(dx, dy);
        if (dist > maxReach) continue;

        const angle = Math.atan2(dy, dx);
        const lobe =
          1 +
          0.32 * Math.sin(angle * 3 + 0.7) +
          0.22 * Math.cos(angle * 5 - 1.1);
        const localRadius = BASE_RADIUS * lobe;
        if (dist > localRadius) continue;

        const falloff = 1 - dist / localRadius;
        const jitter = cellHash(col, row);

        // Scatter: drop more cells toward the outer edge for an uneven, non-circular silhouette.
        if (jitter > falloff * 1.15) continue;

        const alpha = Math.min(0.88, Math.max(0.14, falloff * (0.45 + jitter * 0.6)));
        const ch = CHARS.charAt(Math.floor(Math.random() * CHARS.length));

        ctx.fillStyle = `rgba(11, 22, 44, ${alpha.toFixed(2)})`;
        ctx.fillText(ch, x, y);
      }
    }
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const resize = () => {
      canvas.width = window.innerWidth;
      canvas.height = window.innerHeight;
    };
    resize();

    const onMouseMove = (event: MouseEvent) => {
      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        return;
      }
      const now = performance.now();
      if (now - lastDrawRef.current < 45) return;
      lastDrawRef.current = now;
      drawScattered(event.clientX, event.clientY);
    };

    window.addEventListener("resize", resize, { passive: true });
    window.addEventListener("mousemove", onMouseMove, { passive: true });
    document.addEventListener("mouseleave", clearCanvas);

    return () => {
      window.removeEventListener("resize", resize);
      window.removeEventListener("mousemove", onMouseMove);
      document.removeEventListener("mouseleave", clearCanvas);
    };
  }, [clearCanvas, drawScattered]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-0 h-screen w-screen"
    />
  );
}
