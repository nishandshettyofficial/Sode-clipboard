"use client";

import Image from "next/image";
import QRCode from "qrcode";
import { useEffect, useState } from "react";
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

  // Outer 7x7 rounded ring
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

  // Inner 3x3 rounded core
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

  // Pure white background
  ctx.fillStyle = "#FFFFFF";
  ctx.fillRect(0, 0, canvasSize, canvasSize);

  const offset = margin * cell;

  // Rounded finder patterns (top-left, top-right, bottom-left)
  drawRoundedFinder(ctx, offset, offset, cell, dotColor);
  drawRoundedFinder(ctx, offset + (size - 7) * cell, offset, cell, dotColor);
  drawRoundedFinder(ctx, offset, offset + (size - 7) * cell, cell, dotColor);

  // Circular dot modules for data & alignment (0.5 radius keeps timing/alignment scannable)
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

  return (
    <div className="flex flex-col items-center gap-3 rounded-xl border border-[#E2E6EE] bg-[#FAFBFD] p-4 dark:border-neutral-800 dark:bg-black">
      <div className="flex h-36 w-36 items-center justify-center rounded-xl bg-white p-2 ring-1 ring-[#E2E6EE] dark:ring-neutral-800">
        {qrDataUrl ? (
          <Image
            src={qrDataUrl}
            alt={`QR code for retrieval code ${code}`}
            width={144}
            height={144}
            unoptimized
            className="h-full w-full object-contain"
          />
        ) : (
          <span className="text-xs text-[#5B6475]">Generating QR...</span>
        )}
      </div>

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
  );
}
