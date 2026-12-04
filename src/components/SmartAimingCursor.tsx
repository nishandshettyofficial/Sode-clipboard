"use client";

import { useEffect, useRef } from "react";

interface RectState {
  x: number;
  y: number;
  w: number;
  h: number;
  opacity: number;
}

const DEFAULT_SIZE = 24;
const PADDING = 4;

export function SmartAimingCursor() {
  const boxRef = useRef<HTMLDivElement>(null);
  const dotRef = useRef<HTMLSpanElement>(null);
  const hLineRef = useRef<HTMLSpanElement>(null);
  const vLineRef = useRef<HTMLSpanElement>(null);
  const targetRef = useRef<RectState>({
    x: 0,
    y: 0,
    w: DEFAULT_SIZE,
    h: DEFAULT_SIZE,
    opacity: 0,
  });
  const currentRef = useRef<RectState>({
    x: 0,
    y: 0,
    w: DEFAULT_SIZE,
    h: DEFAULT_SIZE,
    opacity: 0,
  });
  const lockedElRef = useRef<HTMLElement | null>(null);
  const mouseRef = useRef({ x: 0, y: 0 });
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    const finePointer = window.matchMedia("(pointer: fine)").matches;
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!finePointer || reducedMotion) return;

    const tick = () => {
      if (lockedElRef.current && document.contains(lockedElRef.current)) {
        const rect = lockedElRef.current.getBoundingClientRect();
        targetRef.current.x = rect.left - PADDING;
        targetRef.current.y = rect.top - PADDING;
        targetRef.current.w = rect.width + PADDING * 2;
        targetRef.current.h = rect.height + PADDING * 2;
      } else {
        targetRef.current.x = mouseRef.current.x - DEFAULT_SIZE / 2;
        targetRef.current.y = mouseRef.current.y - DEFAULT_SIZE / 2;
        targetRef.current.w = DEFAULT_SIZE;
        targetRef.current.h = DEFAULT_SIZE;
      }

      const curr = currentRef.current;
      const tgt = targetRef.current;
      const ease = 0.22;

      curr.x += (tgt.x - curr.x) * ease;
      curr.y += (tgt.y - curr.y) * ease;
      curr.w += (tgt.w - curr.w) * ease;
      curr.h += (tgt.h - curr.h) * ease;
      curr.opacity += (tgt.opacity - curr.opacity) * 0.18;

      const box = boxRef.current;
      if (box) {
        box.style.transform = `translate3d(${curr.x.toFixed(1)}px, ${curr.y.toFixed(1)}px, 0)`;
        box.style.width = `${curr.w.toFixed(1)}px`;
        box.style.height = `${curr.h.toFixed(1)}px`;
        box.style.opacity = curr.opacity.toFixed(2);
      }

      const dot = dotRef.current;
      if (dot) {
        const dotX = mouseRef.current.x - 2;
        const dotY = mouseRef.current.y - 2;
        dot.style.transform = `translate3d(${dotX.toFixed(1)}px, ${dotY.toFixed(1)}px, 0)`;
        dot.style.opacity = lockedElRef.current ? "0" : curr.opacity.toFixed(2);
      }

      const centerX = curr.x + curr.w / 2;
      const centerY = curr.y + curr.h / 2;
      if (hLineRef.current) {
        hLineRef.current.style.transform = `translate3d(0, ${centerY.toFixed(1)}px, 0)`;
        hLineRef.current.style.opacity = curr.opacity.toFixed(2);
      }
      if (vLineRef.current) {
        vLineRef.current.style.transform = `translate3d(${centerX.toFixed(1)}px, 0, 0)`;
        vLineRef.current.style.opacity = curr.opacity.toFixed(2);
      }

      const settled =
        Math.abs(tgt.x - curr.x) < 0.3 &&
        Math.abs(tgt.y - curr.y) < 0.3 &&
        Math.abs(tgt.w - curr.w) < 0.3 &&
        Math.abs(tgt.h - curr.h) < 0.3 &&
        Math.abs(tgt.opacity - curr.opacity) < 0.01;

      if (settled) {
        rafRef.current = null;
        return;
      }

      rafRef.current = requestAnimationFrame(tick);
    };

    const ensureLoop = () => {
      if (rafRef.current === null) {
        rafRef.current = requestAnimationFrame(tick);
      }
    };

    const onMouseMove = (event: MouseEvent) => {
      const targetEl = event.target instanceof Element ? event.target : null;
      if (targetEl?.closest("[data-cursor-clear='true']")) {
        lockedElRef.current = null;
        targetRef.current.opacity = 0;
        currentRef.current.opacity = 0;
        if (boxRef.current) boxRef.current.style.opacity = "0";
        if (dotRef.current) dotRef.current.style.opacity = "0";
        if (hLineRef.current) hLineRef.current.style.opacity = "0";
        if (vLineRef.current) vLineRef.current.style.opacity = "0";
        return;
      }

      if (targetRef.current.opacity === 0) {
        currentRef.current.x = event.clientX - DEFAULT_SIZE / 2;
        currentRef.current.y = event.clientY - DEFAULT_SIZE / 2;
      }
      mouseRef.current = { x: event.clientX, y: event.clientY };
      targetRef.current.opacity = 1;

      const el = targetEl
        ? targetEl.closest("button, a, [role='tab'], [role='switch']")
        : null;
      lockedElRef.current = el instanceof HTMLElement ? el : null;
      ensureLoop();
    };

    const onMouseLeave = () => {
      lockedElRef.current = null;
      targetRef.current.opacity = 0;
      ensureLoop();
    };

    window.addEventListener("mousemove", onMouseMove, { passive: true });
    document.addEventListener("mouseleave", onMouseLeave);

    return () => {
      window.removeEventListener("mousemove", onMouseMove);
      document.removeEventListener("mouseleave", onMouseLeave);
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, []);

  return (
    <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-15">
      <span
        ref={hLineRef}
        className="absolute top-0 left-0 h-px w-full bg-[#0B162C]/15 opacity-0 dark:bg-slate-200/15"
      />
      <span
        ref={vLineRef}
        className="absolute top-0 left-0 h-full w-px bg-[#0B162C]/15 opacity-0 dark:bg-slate-200/15"
      />
      <div
        ref={boxRef}
        className="absolute top-0 left-0 opacity-0"
        style={{ width: DEFAULT_SIZE, height: DEFAULT_SIZE }}
      >
        <span className="absolute top-0 left-0 h-2 w-2 rounded-tl-[3px] border-t-2 border-l-2 border-[#0B162C] dark:border-slate-200" />
        <span className="absolute top-0 right-0 h-2 w-2 rounded-tr-[3px] border-t-2 border-r-2 border-[#0B162C] dark:border-slate-200" />
        <span className="absolute bottom-0 left-0 h-2 w-2 rounded-bl-[3px] border-b-2 border-l-2 border-[#0B162C] dark:border-slate-200" />
        <span className="absolute right-0 bottom-0 h-2 w-2 rounded-br-[3px] border-r-2 border-b-2 border-[#0B162C] dark:border-slate-200" />
      </div>
      <span
        ref={dotRef}
        className="absolute top-0 left-0 h-1 w-1 rounded-full bg-[#0B162C] opacity-0 dark:bg-slate-200"
      />
    </div>
  );
}
