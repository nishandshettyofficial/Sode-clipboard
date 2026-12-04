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
      "Sode-clipboard generates a short numeric code linked to your item for 1,000 seconds.",
  },
  {
    number: "03",
    title: "Retrieve on any device",
    description:
      "Open Sode-clipboard on your phone, tablet, or second laptop, enter the 6 digits, and copy or download.",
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
            <p className="font-mono text-xs font-medium uppercase tracking-wider text-[#5B6475] dark:text-slate-400">
              How it works
            </p>
            <h2 className="mt-2 text-2xl font-semibold tracking-tight text-[#0B162C] dark:text-slate-100 sm:text-3xl">
              Three steps, zero pairing.
            </h2>
          </div>

          <ol className="divide-y divide-[#E2E6EE] border-y border-[#E2E6EE] dark:divide-neutral-800 dark:border-neutral-800">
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
                    className="flex w-full items-start gap-4 py-4 text-left transition-colors duration-150"
                  >
                    <span
                      className={`mt-0.5 font-mono text-xs font-semibold ${
                        selected
                          ? "text-[#0B162C] dark:text-neutral-100"
                          : "text-[#4A5363] dark:text-neutral-400"
                      }`}
                    >
                      {step.number}
                    </span>
                    <div>
                      <p className="text-sm font-semibold text-[#0B162C] dark:text-neutral-100">
                        {step.title}
                      </p>
                      <p className="mt-1 text-sm leading-relaxed text-[#5B6475] dark:text-neutral-400">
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
          <div className="overflow-hidden rounded-2xl border border-[#E2E6EE] bg-white shadow-[0_12px_32px_-20px_rgba(11,22,44,0.16)] dark:border-neutral-800 dark:bg-neutral-950">
            <div className="flex items-center justify-between border-b border-[#E2E6EE] bg-[#FAFBFD] px-4 py-2.5 dark:border-neutral-800 dark:bg-neutral-900/70">
              <div className="flex items-center gap-1.5" aria-hidden="true">
                <span className="h-2.5 w-2.5 rounded-full bg-[#D7DCE5] dark:bg-neutral-700" />
                <span className="h-2.5 w-2.5 rounded-full bg-[#D7DCE5] dark:bg-neutral-700" />
                <span className="h-2.5 w-2.5 rounded-full bg-[#D7DCE5] dark:bg-neutral-700" />
              </div>
              <span className="font-mono text-[11px] text-[#5B6475] dark:text-neutral-400">
                sode-clipboard.vercel.app
              </span>
              <button
                type="button"
                onClick={() => setIsPlaying((prev) => !prev)}
                className="rounded-md border border-[#E2E6EE] bg-white px-2 py-0.5 text-[11px] font-medium text-[#5B6475] transition-colors duration-150 hover:text-[#0B162C] dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-300 dark:hover:text-white"
              >
                {isPlaying ? "Pause" : "Play"}
              </button>
            </div>

            <div className="p-5 sm:p-6">
              {activeStep === 0 ? (
                <div className="animate-panel-enter space-y-4">
                  <div className="flex items-center justify-between">
                    <span className="rounded-md bg-[#0B162C] px-2.5 py-1 text-xs font-medium text-white dark:bg-neutral-100 dark:text-black">
                      Send
                    </span>
                    <div className="h-2 w-20 rounded bg-[#EEF1F6] dark:bg-neutral-800" />
                  </div>
                  <div className="rounded-xl border border-[#E2E6EE] bg-[#FAFBFD] p-4 dark:border-neutral-800 dark:bg-black">
                    <p className="font-mono text-xs text-[#0B162C] dark:text-neutral-200">
                      ssh -i ~/.ssh/deploy_key ubuntu@192.168.1.42
                    </p>
                    <div className="mt-2 h-2 w-3/5 rounded bg-[#E7EBF2] dark:bg-neutral-800" />
                  </div>
                  <div className="flex items-center justify-between pt-1">
                    <div className="h-2 w-28 rounded bg-[#EEF1F6] dark:bg-neutral-800" />
                    <span className="rounded-lg bg-[#0B162C] px-3 py-1.5 text-xs font-medium text-white dark:bg-neutral-100 dark:text-black">
                      Send
                    </span>
                  </div>
                </div>
              ) : null}

              {activeStep === 1 ? (
                <div className="animate-panel-enter space-y-4 py-3 text-center">
                  <p className="text-xs font-medium text-[#5B6475] dark:text-neutral-400">
                    Retrieval code ready
                  </p>
                  <p className="font-mono text-3xl font-semibold tracking-[0.22em] text-[#0B162C] dark:text-neutral-100">
                    482915
                  </p>
                  <div className="mx-auto flex max-w-xs items-center justify-between border-t border-[#E2E6EE] pt-3 text-[11px] text-[#5B6475] dark:border-neutral-800 dark:text-neutral-400">
                    <span className="font-mono">998s remaining</span>
                    <span className="font-medium text-[#0B162C] dark:text-neutral-200">Copy code</span>
                  </div>
                </div>
              ) : null}

              {activeStep === 2 ? (
                <div className="animate-panel-enter space-y-4">
                  <div className="flex items-center justify-between">
                    <span className="rounded-md bg-[#0B162C] px-2.5 py-1 text-xs font-medium text-white dark:bg-neutral-100 dark:text-black">
                      Retrieve
                    </span>
                    <span className="font-mono text-xs text-[#5B6475] dark:text-neutral-400">
                      482915
                    </span>
                  </div>
                  <div className="rounded-xl border border-[#E2E6EE] bg-[#FAFBFD] p-4 dark:border-neutral-800 dark:bg-black">
                    <p className="font-mono text-xs text-[#0B162C] dark:text-neutral-200">
                      ssh -i ~/.ssh/deploy_key ubuntu@192.168.1.42
                    </p>
                  </div>
                  <div className="flex justify-end">
                    <span className="rounded-lg bg-[#0B162C] px-3 py-1.5 text-xs font-medium text-white dark:bg-neutral-100 dark:text-black">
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
