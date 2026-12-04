"use client";

import Image from "next/image";
import QRCode from "qrcode";
import {
  useEffect,
  useId,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { createPortal } from "react-dom";
import { DownloadIcon } from "@/components/Icons";
import { buildRetrievalUrl } from "@/lib/qr";

interface ShareQrCardProps {
  code: string;
}

function isFinderModule(row: number, col: number, size: number): boolean {
  const inTopLeft = row < 7 && col < 7;
  const inTopRight = row < 7 && col >= size - 7;
  const inBottomLeft = row >= size - 7 && col < 7;
  return inTopLeft || inTopRight || inBottomLeft;
}

function drawRoundedFinder(
  ctx: CanvasRenderingContext2D,
  startX: number,
  startY: number,
  cell: number,
  color: string
) {
  const outerSize = cell * 7;
  const outerRadius = cell * 1.65;
  const innerOffset = cell * 2;
  const innerSize = cell * 3;
  const innerRadius = cell * 0.75;

  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.roundRect(startX, startY, outerSize, outerSize, outerRadius);
  ctx.fill();

  ctx.fillStyle = "#FFFFFF";
  ctx.beginPath();
  ctx.roundRect(
    startX + cell,
    startY + cell,
    outerSize - cell * 2,
    outerSize - cell * 2,
    Math.max(2, outerRadius - cell * 0.65)
  );
  ctx.fill();

  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.roundRect(
    startX + innerOffset,
    startY + innerOffset,
    innerSize,
    innerSize,
    innerRadius
  );
  ctx.fill();
}

function renderDotQrDataUrl(url: string): string {
  const qr = QRCode.create(url, { errorCorrectionLevel: "M" });
  const modules = qr.modules;
  const size = modules.size;
  const margin = 3;
  const canvasSize = 360;
  const cell = canvasSize / (size + margin * 2);
  const dotColor = "#0B162C";

  const canvas = document.createElement("canvas");
  canvas.width = canvasSize;
  canvas.height = canvasSize;
  const ctx = canvas.getContext("2d");
  if (!ctx) return "";

  ctx.fillStyle = "#FFFFFF";
  ctx.fillRect(0, 0, canvasSize, canvasSize);

  const offset = margin * cell;

  drawRoundedFinder(ctx, offset, offset, cell, dotColor);
  drawRoundedFinder(ctx, offset + (size - 7) * cell, offset, cell, dotColor);
  drawRoundedFinder(ctx, offset, offset + (size - 7) * cell, cell, dotColor);

  ctx.fillStyle = dotColor;
  const radius = cell * 0.5;

  for (let row = 0; row < size; row += 1) {
    for (let col = 0; col < size; col += 1) {
      if (isFinderModule(row, col, size)) continue;
      if (!modules.get(row, col)) continue;

      const cx = offset + (col + 0.5) * cell;
      const cy = offset + (row + 0.5) * cell;
      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  return canvas.toDataURL("image/png");
}

function StickerFace({
  code,
  qrDataUrl,
  isBackFlap = false,
  lightFilterId,
}: {
  code: string;
  qrDataUrl: string | null;
  isBackFlap?: boolean;
  lightFilterId?: string;
}) {
  return (
    <div
      style={
        !isBackFlap && lightFilterId
          ? { filter: `url(#${lightFilterId})` }
          : undefined
      }
      className={`sticker-peel-content-unrotate relative flex w-44 flex-col items-center gap-2 overflow-hidden rounded-xl border border-[#E2E6EE] p-3.5 dark:border-neutral-800 ${
        isBackFlap
          ? "bg-gradient-to-b from-[#E7ECF4] via-[#F7F9FC] to-white dark:from-neutral-800 dark:via-neutral-900 dark:to-neutral-950"
          : "bg-white dark:bg-neutral-950"
      }`}
    >
      <div className="flex h-36 w-36 items-center justify-center rounded-xl bg-white p-2 ring-1 ring-[#E2E6EE] dark:ring-neutral-800">
        {qrDataUrl ? (
          <Image
            src={qrDataUrl}
            alt={isBackFlap ? "" : `QR code for retrieval code ${code}`}
            width={144}
            height={144}
            unoptimized
            draggable={false}
            className="h-full w-full object-contain"
          />
        ) : (
          <span className="text-xs text-[#5B6475]">Generating QR...</span>
        )}
      </div>
      <span className="font-mono text-[10px] tracking-wide text-[#5B6475] dark:text-neutral-400">
        {code} · Peel &amp; drag
      </span>
      {isBackFlap ? <span className="sticker-peel-shine" aria-hidden="true" /> : null}
    </div>
  );
}

export function ShareQrCard({ code }: ShareQrCardProps) {
  const rawId = useId().replace(/:/g, "");
  const lightFilterId = `sticker-light-${rawId}`;

  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [detachedPos, setDetachedPos] = useState<{ x: number; y: number } | null>(
    null
  );
  const [isDragging, setIsDragging] = useState(false);

  const stickerRef = useRef<HTMLDivElement>(null);
  const pointLightRef = useRef<SVGFEPointLightElement>(null);
  const dragOffsetRef = useRef({ x: 0, y: 0 });
  const targetAngleRef = useRef(0);
  const currentAngleRef = useRef(0);
  const angleRafRef = useRef<number | null>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        const retrievalUrl = buildRetrievalUrl(window.location.origin, code);
        const dataUrl = renderDotQrDataUrl(retrievalUrl);
        setQrDataUrl(dataUrl || null);
      } catch {
        setQrDataUrl(null);
      }
    }, 0);

    return () => window.clearTimeout(timer);
  }, [code]);

  // Smooth 360-degree peel-angle interpolation & specular point light tracking
  useEffect(() => {
    const animateAngle = () => {
      const el = stickerRef.current;
      if (!el) {
        angleRafRef.current = null;
        return;
      }

      // Shortest angular distance across -180..180 wrap
      let delta = targetAngleRef.current - currentAngleRef.current;
      while (delta > 180) delta -= 360;
      while (delta < -180) delta += 360;

      currentAngleRef.current += delta * 0.22;
      el.style.setProperty("--peel-angle", `${currentAngleRef.current.toFixed(1)}deg`);

      if (Math.abs(delta) < 0.2) {
        currentAngleRef.current = targetAngleRef.current;
        el.style.setProperty("--peel-angle", `${currentAngleRef.current.toFixed(1)}deg`);
        angleRafRef.current = null;
        return;
      }

      angleRafRef.current = requestAnimationFrame(animateAngle);
    };

    const onMouseMove = (event: MouseEvent) => {
      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        return;
      }
      const el = stickerRef.current;
      if (!el) return;

      const rect = el.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const dx = event.clientX - cx;
      const dy = event.clientY - cy;

      if (Math.hypot(dx, dy) < 220) {
        // Angle in degrees where 0deg peels from the top edge toward the cursor
        const deg = (Math.atan2(dy, dx) * 180) / Math.PI + 90;
        targetAngleRef.current = deg;
        if (angleRafRef.current === null) {
          angleRafRef.current = requestAnimationFrame(animateAngle);
        }
      }

      if (pointLightRef.current) {
        pointLightRef.current.setAttribute("x", String(Math.round(event.clientX - rect.left)));
        pointLightRef.current.setAttribute("y", String(Math.round(event.clientY - rect.top)));
      }
    };

    window.addEventListener("mousemove", onMouseMove, { passive: true });
    return () => {
      window.removeEventListener("mousemove", onMouseMove);
      if (angleRafRef.current !== null) {
        cancelAnimationFrame(angleRafRef.current);
        angleRafRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (!isDragging) return;

    const onPointerMove = (event: PointerEvent) => {
      const el = stickerRef.current;
      const w = el?.offsetWidth ?? 176;
      const h = el?.offsetHeight ?? 196;
      const margin = 12;
      const maxX = Math.max(margin, window.innerWidth - w - margin);
      const maxY = Math.max(margin, window.innerHeight - h - margin);

      const nextX = Math.min(
        maxX,
        Math.max(margin, event.clientX - dragOffsetRef.current.x)
      );
      const nextY = Math.min(
        maxY,
        Math.max(margin, event.clientY - dragOffsetRef.current.y)
      );
      setDetachedPos({ x: nextX, y: nextY });
    };

    const onPointerUp = () => {
      setIsDragging(false);
    };

    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onPointerUp);

    return () => {
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onPointerUp);
    };
  }, [isDragging]);

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    const target = event.target;
    if (target instanceof Element && target.closest("a, button")) {
      return;
    }

    const rect = stickerRef.current?.getBoundingClientRect();
    if (!rect) return;

    dragOffsetRef.current = {
      x: event.clientX - rect.left,
      y: event.clientY - rect.top,
    };

    if (!detachedPos) {
      setDetachedPos({ x: rect.left, y: rect.top });
    }
    setIsDragging(true);
  };

  const stickerNode = (
    <div
      ref={stickerRef}
      data-cursor-clear="true"
      data-peeling={isDragging ? "true" : "false"}
      onPointerDown={handlePointerDown}
      style={
        detachedPos
          ? {
              position: "fixed",
              left: `${detachedPos.x}px`,
              top: `${detachedPos.y}px`,
              zIndex: 50,
            }
          : undefined
      }
      className={`sticker-peel-container w-44 ${
        isDragging ? "cursor-grabbing" : "cursor-grab"
      }`}
    >
      <svg width="0" height="0" aria-hidden="true" className="absolute">
        <defs>
          <filter id={lightFilterId}>
            <feGaussianBlur stdDeviation="2" result="blur" />
            <feSpecularLighting
              result="spec"
              in="blur"
              specularExponent="85"
              specularConstant="0.45"
              lightingColor="#ffffff"
            >
              <fePointLight ref={pointLightRef} x="88" y="88" z="140" />
            </feSpecularLighting>
            <feComposite in="spec" in2="SourceAlpha" operator="in" result="specMask" />
            <feComposite
              in="SourceGraphic"
              in2="specMask"
              operator="arithmetic"
              k1="0"
              k2="1"
              k3="0.4"
              k4="0"
            />
          </filter>
        </defs>
      </svg>

      <div className="sticker-peel-rotator">
        <div className="sticker-peel-main">
          <StickerFace
            code={code}
            qrDataUrl={qrDataUrl}
            lightFilterId={lightFilterId}
          />
        </div>
        <div className="sticker-peel-flap" aria-hidden="true">
          <StickerFace code={code} qrDataUrl={qrDataUrl} isBackFlap />
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex flex-col items-center gap-2">
      {!detachedPos ? (
        <p className="font-mono text-[11px] tracking-tight text-[#5B6475] dark:text-neutral-400">
          Peel &amp; stick anywhere ↘
        </p>
      ) : null}
      {detachedPos ? (
        <div className="flex h-48 w-44 flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-[#CBD3E1] bg-[#FAFBFD] p-4 text-center dark:border-neutral-800 dark:bg-black">
          <p className="text-xs text-[#5B6475] dark:text-neutral-400">
            QR sticker placed
          </p>
          <button
            type="button"
            onClick={() => setDetachedPos(null)}
            className="rounded-lg border border-[#E2E6EE] bg-white px-3 py-1.5 text-xs font-medium text-[#0B162C] transition-colors duration-150 hover:bg-[#F1F3F7] dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-100 dark:hover:bg-neutral-800"
          >
            Dock QR back
          </button>
        </div>
      ) : (
        stickerNode
      )}

      {detachedPos && typeof document !== "undefined"
        ? createPortal(stickerNode, document.body)
        : null}

      {qrDataUrl ? (
        <a
          href={qrDataUrl}
          download={`sode-clipboard-${code}.png`}
          className="inline-flex w-44 items-center justify-center gap-1.5 rounded-lg border border-[#E2E6EE] bg-white px-3 py-1.5 text-xs font-medium text-[#0B162C] transition-colors duration-150 hover:bg-[#F1F3F7] dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-100 dark:hover:bg-neutral-800"
        >
          <DownloadIcon className="h-3.5 w-3.5" />
          <span>Download QR</span>
        </a>
      ) : null}
    </div>
  );
}
