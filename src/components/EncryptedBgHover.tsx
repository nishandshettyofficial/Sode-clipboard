"use client";

import { useCallback, useEffect, useRef, useState } from "react";

const CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
const CHAR_COUNT = 2600;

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
  const lastScrambleRef = useRef(0);

  const handlePointerMove = useCallback((event: MouseEvent) => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      return;
    }

    setCoords({ x: event.clientX, y: event.clientY });

    const now = performance.now();
    if (now - lastScrambleRef.current > 60) {
      lastScrambleRef.current = now;
      setRandomText(generateRandomGrid(CHAR_COUNT));
    }
  }, []);

  const handlePointerLeave = useCallback(() => {
    setCoords(null);
  }, []);

  useEffect(() => {
    window.addEventListener("mousemove", handlePointerMove, { passive: true });
    document.addEventListener("mouseleave", handlePointerLeave);
    return () => {
      window.removeEventListener("mousemove", handlePointerMove);
      document.removeEventListener("mouseleave", handlePointerLeave);
    };
  }, [handlePointerMove, handlePointerLeave]);

  const maskStyle = coords
    ? {
        WebkitMaskImage: `radial-gradient(240px circle at ${coords.x}px ${coords.y}px, #000 0%, rgba(0,0,0,0.45) 45%, transparent 75%)`,
        maskImage: `radial-gradient(240px circle at ${coords.x}px ${coords.y}px, #000 0%, rgba(0,0,0,0.45) 45%, transparent 75%)`,
      }
    : undefined;

  return (
    <div
      aria-hidden="true"
      className={`pointer-events-none fixed inset-0 z-0 overflow-hidden transition-opacity duration-200 ${
        coords ? "opacity-100" : "opacity-0"
      }`}
      style={maskStyle}
    >
      <p className="h-full w-full select-none break-all font-mono text-[11px] leading-[1.35] tracking-[0.18em] text-black/30">
        {randomText}
      </p>
    </div>
  );
}
