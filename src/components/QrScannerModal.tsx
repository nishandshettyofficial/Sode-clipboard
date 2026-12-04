"use client";

import jsQR from "jsqr";
import { useEffect, useRef, useState } from "react";
import { CloseIcon } from "@/components/Icons";
import { extractCodeFromQrPayload } from "@/lib/qr";

interface QrScannerModalProps {
  onClose: () => void;
  onDetected: (code: string) => void;
}

export function QrScannerModal({ onClose, onDetected }: QrScannerModalProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [scanHint, setScanHint] = useState<string>("Point your camera at a Sode-clipboard QR code.");

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  useEffect(() => {
    let cancelled = false;
    let stream: MediaStream | null = null;
    let timerId: number | null = null;

    const stopStream = () => {
      if (timerId !== null) {
        window.clearInterval(timerId);
        timerId = null;
      }
      if (stream) {
        for (const track of stream.getTracks()) {
          track.stop();
        }
        stream = null;
      }
    };

    const startScanner = async () => {
      if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== "function") {
        setCameraError("Camera access is unavailable in this browser. Enter the 6-digit code manually.");
        return;
      }

      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: "environment" },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
          audio: false,
        });
      } catch {
        if (!cancelled) {
          setCameraError(
            "Camera permission was denied or no camera was found. Enter the 6-digit code manually."
          );
        }
        return;
      }

      if (cancelled) {
        stopStream();
        return;
      }

      const video = videoRef.current;
      if (!video) {
        stopStream();
        return;
      }

      video.srcObject = stream;
      await video.play().catch(() => undefined);

      timerId = window.setInterval(() => {
        const currentVideo = videoRef.current;
        const canvas = canvasRef.current;
        if (!currentVideo || !canvas || currentVideo.readyState < 2) return;

        const width = currentVideo.videoWidth;
        const height = currentVideo.videoHeight;
        if (!width || !height) return;

        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        if (!ctx) return;

        ctx.drawImage(currentVideo, 0, 0, width, height);
        const imageData = ctx.getImageData(0, 0, width, height);
        const decoded = jsQR(imageData.data, width, height, {
          inversionAttempts: "dontInvert",
        });

        if (!decoded?.data) return;

        const code = extractCodeFromQrPayload(decoded.data);
        if (code) {
          stopStream();
          onDetected(code);
        } else {
          setScanHint("QR code detected, but it does not contain a 6-digit retrieval code.");
        }
      }, 150);
    };

    void startScanner();

    return () => {
      cancelled = true;
      stopStream();
    };
  }, [onDetected]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Scan QR code"
      data-cursor-clear="true"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
    >
      <div className="animate-panel-enter w-full max-w-md overflow-hidden rounded-2xl border border-[#E2E6EE] bg-white shadow-2xl dark:border-neutral-800 dark:bg-neutral-950">
        <div className="flex items-center justify-between border-b border-[#E2E6EE] px-5 py-3.5 dark:border-neutral-800">
          <h3 className="text-sm font-semibold text-[#0B162C] dark:text-neutral-100">
            Scan QR code
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close QR scanner"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#5B6475] transition-colors duration-150 hover:bg-[#F1F3F7] hover:text-[#0B162C] dark:text-neutral-400 dark:hover:bg-neutral-900 dark:hover:text-neutral-100"
          >
            <CloseIcon className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 p-5">
          {cameraError ? (
            <div role="alert" className="rounded-xl bg-[#FEF3F2] px-4 py-5">
              <p className="text-sm font-medium text-[#B42318]">{cameraError}</p>
            </div>
          ) : (
            <div className="relative aspect-square w-full overflow-hidden rounded-xl bg-black">
              <video
                ref={videoRef}
                playsInline
                muted
                autoPlay
                className="h-full w-full object-cover"
              />
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-10 rounded-xl border-2 border-white/75"
              />
            </div>
          )}

          <canvas ref={canvasRef} className="hidden" aria-hidden="true" />

          <div className="flex items-center justify-between gap-3">
            <p className="text-xs text-[#5B6475] dark:text-neutral-400">
              {cameraError ? "Use manual 6-digit code entry instead." : scanHint}
            </p>
            <button
              type="button"
              onClick={onClose}
              className="shrink-0 rounded-lg border border-[#E2E6EE] bg-white px-3 py-1.5 text-xs font-medium text-[#0B162C] transition-colors duration-150 hover:bg-[#F1F3F7] dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-100 dark:hover:bg-neutral-800"
            >
              Cancel
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
