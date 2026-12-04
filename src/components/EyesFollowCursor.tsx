"use client";

import { useEffect, useRef, useState } from "react";

interface PupilOffset {
  x: number;
  y: number;
}

const MAX_OFFSET_X = 3.5;
const MAX_OFFSET_Y = 4.5;

export function EyesFollowCursor() {
  const containerRef = useRef<HTMLDivElement>(null);
  const [offset, setOffset] = useState<PupilOffset>({ x: 0, y: 0 });

  useEffect(() => {
    const onMouseMove = (event: MouseEvent) => {
      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        return;
      }
      const el = containerRef.current;
      if (!el) return;

      const rect = el.getBoundingClientRect();
      const centerX = rect.left + rect.width / 2;
      const centerY = rect.top + rect.height / 2;

      const dx = event.clientX - centerX;
      const dy = event.clientY - centerY;
      const angle = Math.atan2(dy, dx);
      const distance = Math.hypot(dx, dy);
      const scale = Math.min(1, distance / 140);

      setOffset({
        x: Math.cos(angle) * MAX_OFFSET_X * scale,
        y: Math.sin(angle) * MAX_OFFSET_Y * scale,
      });
    };

    window.addEventListener("mousemove", onMouseMove, { passive: true });
    return () => window.removeEventListener("mousemove", onMouseMove);
  }, []);

  const pupilStyle = {
    transform: `translate3d(${offset.x.toFixed(2)}px, ${offset.y.toFixed(2)}px, 0)`,
  };

  return (
    <div
      ref={containerRef}
      aria-hidden="true"
      className="pointer-events-none inline-flex items-center gap-1.5 select-none"
    >
      {[0, 1].map((eye) => (
        <span
          key={eye}
          className="flex h-6 w-5 items-center justify-center rounded-full border-2 border-[#0B162C] bg-[#FFFDF7] shadow-[2px_2px_0_#0B162C] dark:border-neutral-200 dark:bg-neutral-950 dark:shadow-[2px_2px_0_#A3A3A3]"
        >
          <span
            style={pupilStyle}
            className="relative flex h-2.5 w-2.5 items-center justify-center rounded-full bg-[#0B162C] transition-transform duration-75 ease-out dark:bg-neutral-100"
          >
            <span className="absolute top-0.5 right-0.5 h-0.5 w-0.5 rounded-full bg-white dark:bg-black" />
          </span>
        </span>
      ))}
    </div>
  );
}
