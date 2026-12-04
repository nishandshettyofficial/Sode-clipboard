"use client";

import { useEffect, useRef } from "react";

const CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
const CELL_W = 13;
const CELL_H = 16;
const BASE_RADIUS = 195;

function cellHash(col: number, row: number): number {
  const n = Math.sin(col * 127.1 + row * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

function charForCell(col: number, row: number, phaseStep: number): string {
  const idx = Math.floor(cellHash(col + phaseStep * 0.03, row) * CHARS.length);
  return CHARS.charAt(idx % CHARS.length);
}

export function EncryptedBgHover() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const targetRef = useRef({ x: 0, y: 0, active: false });
  const currentRef = useRef({ x: 0, y: 0, alpha: 0, phase: 0 });
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const resize = () => {
      canvas.width = window.innerWidth;
      canvas.height = window.innerHeight;
    };
    resize();

    const drawFluid = () => {
      const target = targetRef.current;
      const curr = currentRef.current;

      // Smooth fluid inertia toward target cursor and fade alpha
      const targetAlpha = target.active ? 1 : 0;
      curr.x += (target.x - curr.x) * 0.14;
      curr.y += (target.y - curr.y) * 0.14;
      curr.alpha += (targetAlpha - curr.alpha) * 0.12;
      curr.phase += 0.04;

      ctx.clearRect(0, 0, canvas.width, canvas.height);

      if (curr.alpha > 0.01) {
        ctx.font = "500 11px ui-monospace, SFMono-Regular, Menlo, monospace";
        ctx.textBaseline = "top";

        const maxReach = BASE_RADIUS * 1.15;
        const minCol = Math.max(0, Math.floor((curr.x - maxReach) / CELL_W));
        const maxCol = Math.min(
          Math.ceil(canvas.width / CELL_W),
          Math.ceil((curr.x + maxReach) / CELL_W)
        );
        const minRow = Math.max(0, Math.floor((curr.y - maxReach) / CELL_H));
        const maxRow = Math.min(
          Math.ceil(canvas.height / CELL_H),
          Math.ceil((curr.y + maxReach) / CELL_H)
        );

        const phaseStep = Math.floor(curr.phase);
        const isDarkMode = document.documentElement.classList.contains("dark");
        const rgb = isDarkMode ? "203, 213, 225" : "11, 22, 44";

        for (let row = minRow; row <= maxRow; row += 1) {
          const y = row * CELL_H;
          for (let col = minCol; col <= maxCol; col += 1) {
            const x = col * CELL_W;
            const dx = x - curr.x;
            const dy = y - curr.y;
            const dist = Math.hypot(dx, dy);
            if (dist > maxReach) continue;

            const angle = Math.atan2(dy, dx);
            const fluidRim =
              1 +
              0.05 * Math.sin(angle * 3 + curr.phase) +
              0.03 * Math.cos(angle * 5 - curr.phase * 0.7);
            const localRadius = BASE_RADIUS * fluidRim;
            if (dist > localRadius) continue;

            const normDist = dist / localRadius;
            // Smooth cubic falloff so the circle glides like fluid
            const falloff = Math.pow(1 - normDist, 1.5);
            const alpha = Math.min(0.88, falloff * 0.92 * curr.alpha);
            if (alpha < 0.02) continue;

            ctx.fillStyle = `rgba(${rgb}, ${alpha.toFixed(2)})`;
            ctx.fillText(charForCell(col, row, phaseStep), x, y);
          }
        }
      }

      const settledPos =
        Math.abs(target.x - curr.x) < 0.4 && Math.abs(target.y - curr.y) < 0.4;
      const settledAlpha = Math.abs(targetAlpha - curr.alpha) < 0.01;

      if (!target.active && settledAlpha) {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        rafRef.current = null;
        return;
      }

      if (settledPos && settledAlpha) {
        rafRef.current = null;
        return;
      }

      rafRef.current = requestAnimationFrame(drawFluid);
    };

    const ensureLoop = () => {
      if (rafRef.current === null) {
        rafRef.current = requestAnimationFrame(drawFluid);
      }
    };

    const onMouseMove = (event: MouseEvent) => {
      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        return;
      }
      if (!targetRef.current.active && currentRef.current.alpha < 0.02) {
        currentRef.current.x = event.clientX;
        currentRef.current.y = event.clientY;
      }
      targetRef.current.x = event.clientX;
      targetRef.current.y = event.clientY;
      targetRef.current.active = true;
      ensureLoop();
    };

    const onMouseLeave = () => {
      targetRef.current.active = false;
      ensureLoop();
    };

    window.addEventListener("resize", resize, { passive: true });
    window.addEventListener("mousemove", onMouseMove, { passive: true });
    document.addEventListener("mouseleave", onMouseLeave);

    return () => {
      window.removeEventListener("resize", resize);
      window.removeEventListener("mousemove", onMouseMove);
      document.removeEventListener("mouseleave", onMouseLeave);
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-0 h-screen w-screen"
    />
  );
}
