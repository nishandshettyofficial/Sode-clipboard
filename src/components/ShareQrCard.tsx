"use client";

import Image from "next/image";
import QRCode from "qrcode";
import { useEffect, useState } from "react";
import { DownloadIcon } from "@/components/Icons";
import { buildRetrievalUrl } from "@/lib/qr";

interface ShareQrCardProps {
  code: string;
}

export function ShareQrCard({ code }: ShareQrCardProps) {
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const origin = window.location.origin;
    const retrievalUrl = buildRetrievalUrl(origin, code);

    void QRCode.toDataURL(retrievalUrl, {
      width: 320,
      margin: 2,
      errorCorrectionLevel: "M",
      color: {
        dark: "#0B162C",
        light: "#FFFFFF",
      },
    })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrDataUrl(null);
      });

    return () => {
      active = false;
    };
  }, [code]);

  return (
    <div className="flex flex-col items-center gap-3 rounded-xl border border-[#E2E6EE] bg-[#FAFBFD] p-4 dark:border-neutral-800 dark:bg-black">
      <div className="flex h-36 w-36 items-center justify-center rounded-lg bg-white p-2 ring-1 ring-[#E2E6EE] dark:ring-neutral-800">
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
