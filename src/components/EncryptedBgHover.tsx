"use client";

import { useCallback, useEffect, useRef, useState } from "react";

const CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";

function computeGridLength(): number {
  if (typeof window === "undefined") return 8000;
  const cols = Math.ceil(window.innerWidth / 8);
  const rows = Math.ceil(window.innerHeight / 14);
  return Math.max(4000, cols * rows + 400);
}

function generateRandomGrid(length: number): string {
  let result = "";
  for (let i = 0; i < length; i += 1) {
    result += CHARS.charAt(Math.floor(Math.random() * CHARS.length));
  }
  return result;
}

export function EncryptedBgHover() {
  const [coords, setCoords] = useState<{ x: number; y: number } | null>(null);
  const [randomText, setRandomText] = useState("");
  const gridLengthRef = useRef(8000);
  const lastScrambleRef = useRef(0);

  const handlePointerMove = useCallback((event: MouseEvent) => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      return;
    }

    setCoords({ x: event.clientX, y: event.clientY });

    const now = performance.now();
    if (now - lastScrambleRef.current > 55) {
      lastScrambleRef.current = now;
      setRandomText(generateRandomGrid(gridLengthRef.current));
    }
  }, []);

  const handlePointerLeave = useCallback(() => {
    setCoords(null);
  }, []);

  useEffect(() => {
    const updateSize = () => {
      gridLengthRef.current = computeGridLength();
    };
    updateSize();

    window.addEventListener("resize", updateSize, { passive: true });
    window.addEventListener("mousemove", handlePointerMove, { passive: true });
    document.addEventListener("mouseleave", handlePointerLeave);
    return () => {
      window.removeEventListener("resize", updateSize);
      window.removeEventListener("mousemove", handlePointerMove);
      document.removeEventListener("mouseleave", handlePointerLeave);
    };
  }, [handlePointerMove, handlePointerLeave]);

  const maskStyle = coords
    ? {
        WebkitMaskImage: `radial-gradient(280px circle at ${coords.x}px ${coords.y}px, #000 0%, rgba(0,0,0,0.75) 45%, transparent 78%)`,
        maskImage: `radial-gradient(280px circle at ${coords.x}px ${coords.y}px, #000 0%, rgba(0,0,0,0.75) 45%, transparent 78%)`,
      }
    : undefined;

  return (
    <div
      aria-hidden="true"
      className={`pointer-events-none fixed inset-0 z-0 h-screen w-screen overflow-hidden transition-opacity duration-200 ${
        coords ? "opacity-100" : "opacity-0"
      }`}
      style={maskStyle}
    >
      <p className="h-full w-full select-none break-all font-mono text-[11px] font-medium leading-[1.35] tracking-[0.16em] text-black/80">
        {randomText}
      </p>
    </div>
  );
}
