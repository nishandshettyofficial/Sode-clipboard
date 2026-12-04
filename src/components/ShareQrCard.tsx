"use client";

import Image from "next/image";
import QRCode from "qrcode";
import {
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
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

export function ShareQrCard({ code }: ShareQrCardProps) {
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [peelAmount, setPeelAmount] = useState(0);
  const [detachedPos, setDetachedPos] = useState<{ x: number; y: number } | null>(
    null
  );
  const [isDragging, setIsDragging] = useState(false);

  const cardRef = useRef<HTMLDivElement>(null);
  const dragOffsetRef = useRef({ x: 0, y: 0 });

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

  // Subtle proximity peel when pointer approaches the QR sticker
  useEffect(() => {
    const onMouseMove = (event: MouseEvent) => {
      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        return;
      }
      const el = cardRef.current;
      if (!el || isDragging) return;

      const rect = el.getBoundingClientRect();
      const nearX = Math.max(rect.left, Math.min(event.clientX, rect.right));
      const nearY = Math.max(rect.top, Math.min(event.clientY, rect.bottom));
      const dist = Math.hypot(event.clientX - nearX, event.clientY - nearY);

      if (dist > 90) {
        setPeelAmount(0);
      } else {
        const next = Math.min(1, Math.max(0.25, 1 - dist / 90));
        setPeelAmount(Number(next.toFixed(2)));
      }
    };

    window.addEventListener("mousemove", onMouseMove, { passive: true });
    return () => window.removeEventListener("mousemove", onMouseMove);
  }, [isDragging]);

  // Global drag listeners when sticker is being peeled & moved
  useEffect(() => {
    if (!isDragging) return;

    const onPointerMove = (event: PointerEvent) => {
      const card = cardRef.current;
      const w = card?.offsetWidth ?? 176;
      const h = card?.offsetHeight ?? 210;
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

    const rect = cardRef.current?.getBoundingClientRect();
    if (!rect) return;

    dragOffsetRef.current = {
      x: event.clientX - rect.left,
      y: event.clientY - rect.top,
    };

    if (!detachedPos) {
      setDetachedPos({ x: rect.left, y: rect.top });
    }
    setIsDragging(true);
    setPeelAmount(1);
  };

  const peelFoldSize = isDragging ? 26 : Math.round(peelAmount * 22);
  const tiltDeg = isDragging ? -2.5 : Number((-peelAmount * 1.4).toFixed(2));

  return (
    <>
      {detachedPos ? (
        <div className="flex h-52 w-44 items-center justify-center rounded-xl border border-dashed border-[#CBD3E1] bg-[#FAFBFD] p-4 text-center dark:border-neutral-800 dark:bg-black">
          <button
            type="button"
            onClick={() => {
              setDetachedPos(null);
              setPeelAmount(0);
            }}
            className="rounded-lg border border-[#E2E6EE] bg-white px-3 py-1.5 text-xs font-medium text-[#0B162C] transition-colors duration-150 hover:bg-[#F1F3F7] dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-100 dark:hover:bg-neutral-800"
          >
            Dock QR back
          </button>
        </div>
      ) : null}

      <div
        ref={cardRef}
        data-cursor-clear="true"
        onPointerDown={handlePointerDown}
        style={{
          ...(detachedPos
            ? {
                position: "fixed",
                left: `${detachedPos.x}px`,
                top: `${detachedPos.y}px`,
                zIndex: 45,
              }
            : undefined),
          transform: `rotate(${tiltDeg}deg) scale(${isDragging ? 1.04 : 1 + peelAmount * 0.015})`,
        }}
        className={`relative flex w-44 touch-none select-none flex-col items-center gap-2.5 rounded-xl border border-[#E2E6EE] bg-[#FAFBFD] p-3.5 transition-[transform,box-shadow] duration-200 ease-out dark:border-neutral-800 dark:bg-neutral-950 ${
          isDragging
            ? "cursor-grabbing shadow-[0_22px_42px_-14px_rgba(11,22,44,0.38)]"
            : "cursor-grab shadow-[0_6px_18px_-10px_rgba(11,22,44,0.18)]"
        }`}
      >
        {/* Sticker peel corner flap */}
        <span
          aria-hidden="true"
          style={{
            width: `${peelFoldSize}px`,
            height: `${peelFoldSize}px`,
          }}
          className="pointer-events-none absolute top-0 right-0 rounded-bl-lg bg-gradient-to-bl from-[#E2E6EE] via-white to-[#CBD3E1] shadow-[-2px_2px_6px_rgba(11,22,44,0.16)] transition-[width,height] duration-200 ease-out dark:from-neutral-700 dark:via-neutral-800 dark:to-neutral-900"
        />

        <div className="flex h-36 w-36 items-center justify-center rounded-xl bg-white p-2 ring-1 ring-[#E2E6EE] dark:ring-neutral-800">
          {qrDataUrl ? (
            <Image
              src={qrDataUrl}
              alt={`QR code for retrieval code ${code}`}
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

        <p className="font-mono text-[10px] tracking-wide text-[#5B6475] dark:text-neutral-400">
          Drag sticker anywhere
        </p>

        {qrDataUrl ? (
          <a
            href={qrDataUrl}
            download={`sode-clipboard-${code}.png`}
            className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-[#E2E6EE] bg-white px-3 py-1.5 text-xs font-medium text-[#0B162C] transition-colors duration-150 hover:bg-[#F1F3F7] dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-100 dark:hover:bg-neutral-800"
          >
            <DownloadIcon className="h-3.5 w-3.5" />
            <span>Download QR</span>
          </a>
        ) : null}
      </div>
    </>
  );
}
