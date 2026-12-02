"use client";

import { useEffect, useState } from "react";

interface StepSpec {
  number: string;
  title: string;
  description: string;
}

const STEPS: ReadonlyArray<StepSpec> = [
  {
    number: "01",
    title: "Add text, an image, or a file",
    description:
      "Paste from your clipboard or drop a file into the Send tab. No account or pairing step is needed.",
  },
  {
    number: "02",
    title: "Receive a 6-digit code",
    description:
      "ClipBridge generates a short numeric code linked to your item for 1,000 seconds.",
  },
  {
    number: "03",
    title: "Retrieve on any device",
    description:
      "Open ClipBridge on your phone, tablet, or second laptop, enter the 6 digits, and copy or download.",
  },
];

export function HowItWorks() {
  const [activeStep, setActiveStep] = useState(0);
  const [isPlaying, setIsPlaying] = useState(true);

  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (media.matches || !isPlaying) return;
    const timer = window.setInterval(() => {
      if (media.matches) return;
      setActiveStep((prev) => (prev + 1) % STEPS.length);
    }, 3200);
    return () => window.clearInterval(timer);
  }, [isPlaying]);

  return (
    <section
      id="how-it-works"
      className="mx-auto w-full max-w-5xl scroll-mt-20 px-4 py-16 sm:px-6 sm:py-20"
    >
      <div className="grid gap-10 lg:grid-cols-12 lg:items-center">
        <div className="space-y-6 lg:col-span-6">
          <div>
            <p className="font-mono text-xs font-medium uppercase tracking-wider text-[#5B6475]">
              How it works
            </p>
            <h2 className="mt-2 text-2xl font-semibold tracking-tight text-[#0B162C] sm:text-3xl">
              Three steps, zero pairing.
            </h2>
          </div>

          <ol className="divide-y divide-[#E2E6EE] border-y border-[#E2E6EE]">
            {STEPS.map((step, index) => {
              const selected = activeStep === index;
              return (
                <li key={step.number}>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveStep(index);
                      setIsPlaying(false);
                    }}
                    className={`flex w-full items-start gap-4 py-4 text-left transition-colors duration-150 ${
                      selected ? "opacity-100" : "opacity-70 hover:opacity-100"
                    }`}
                  >
                    <span
                      className={`mt-0.5 font-mono text-xs font-semibold ${
                        selected ? "text-[#0B162C]" : "text-[#8A94A6]"
                      }`}
                    >
                      {step.number}
                    </span>
                    <div>
                      <p className="text-sm font-semibold text-[#0B162C]">
                        {step.title}
                      </p>
                      <p className="mt-1 text-sm leading-relaxed text-[#5B6475]">
                        {step.description}
                      </p>
                    </div>
                  </button>
                </li>
              );
            })}
          </ol>
        </div>

        {/* Stageshow-style miniature product walkthrough */}
        <div className="lg:col-span-6">
          <div className="overflow-hidden rounded-2xl border border-[#E2E6EE] bg-white shadow-[0_12px_32px_-20px_rgba(11,22,44,0.16)]">
            <div className="flex items-center justify-between border-b border-[#E2E6EE] bg-[#FAFBFD] px-4 py-2.5">
              <div className="flex items-center gap-1.5" aria-hidden="true">
                <span className="h-2.5 w-2.5 rounded-full bg-[#D7DCE5]" />
                <span className="h-2.5 w-2.5 rounded-full bg-[#D7DCE5]" />
                <span className="h-2.5 w-2.5 rounded-full bg-[#D7DCE5]" />
              </div>
              <span className="font-mono text-[11px] text-[#5B6475]">
                clipbridge.app
              </span>
              <button
                type="button"
                onClick={() => setIsPlaying((prev) => !prev)}
                className="rounded-md border border-[#E2E6EE] bg-white px-2 py-0.5 text-[11px] font-medium text-[#5B6475] transition-colors duration-150 hover:text-[#0B162C]"
              >
                {isPlaying ? "Pause" : "Play"}
              </button>
            </div>

            <div className="p-5 sm:p-6">
              {activeStep === 0 ? (
                <div className="animate-panel-enter space-y-4">
                  <div className="flex items-center justify-between">
                    <span className="rounded-md bg-[#0B162C] px-2.5 py-1 text-xs font-medium text-white">
                      Send
                    </span>
                    <div className="h-2 w-20 rounded bg-[#EEF1F6]" />
                  </div>
                  <div className="rounded-xl border border-[#E2E6EE] bg-[#FAFBFD] p-4">
                    <p className="font-mono text-xs text-[#0B162C]">
                      ssh -i ~/.ssh/deploy_key ubuntu@192.168.1.42
                    </p>
                    <div className="mt-2 h-2 w-3/5 rounded bg-[#E7EBF2]" />
                  </div>
                  <div className="flex items-center justify-between pt-1">
                    <div className="h-2 w-28 rounded bg-[#EEF1F6]" />
                    <span className="rounded-lg bg-[#0B162C] px-3 py-1.5 text-xs font-medium text-white">
                      Send
                    </span>
                  </div>
                </div>
              ) : null}

              {activeStep === 1 ? (
                <div className="animate-panel-enter space-y-4 py-3 text-center">
                  <p className="text-xs font-medium text-[#5B6475]">
                    Retrieval code ready
                  </p>
                  <p className="font-mono text-3xl font-semibold tracking-[0.22em] text-[#0B162C]">
                    482915
                  </p>
                  <div className="mx-auto flex max-w-xs items-center justify-between border-t border-[#E2E6EE] pt-3 text-[11px] text-[#5B6475]">
                    <span className="font-mono">998s remaining</span>
                    <span className="font-medium text-[#0B162C]">Copy code</span>
                  </div>
                </div>
              ) : null}

              {activeStep === 2 ? (
                <div className="animate-panel-enter space-y-4">
                  <div className="flex items-center justify-between">
                    <span className="rounded-md bg-[#0B162C] px-2.5 py-1 text-xs font-medium text-white">
                      Retrieve
                    </span>
                    <span className="font-mono text-xs text-[#5B6475]">
                      482915
                    </span>
                  </div>
                  <div className="rounded-xl border border-[#E2E6EE] bg-[#FAFBFD] p-4">
                    <p className="font-mono text-xs text-[#0B162C]">
                      ssh -i ~/.ssh/deploy_key ubuntu@192.168.1.42
                    </p>
                  </div>
                  <div className="flex justify-end">
                    <span className="rounded-lg bg-[#0B162C] px-3 py-1.5 text-xs font-medium text-white">
                      Copied to device
                    </span>
                  </div>
                </div>
              ) : null}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
