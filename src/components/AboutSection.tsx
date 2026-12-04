import { ClipBridgeMark } from "@/components/Icons";

export function AboutSection() {
  return (
    <>
      <section
        id="about"
        className="mx-auto w-full max-w-5xl scroll-mt-20 border-t border-[#E2E6EE] px-4 py-16 dark:border-neutral-800 sm:px-6 sm:py-20"
      >
        <div className="grid gap-8 md:grid-cols-12">
          <div className="md:col-span-5">
            <p className="font-mono text-xs font-medium uppercase tracking-wider text-[#5B6475] dark:text-neutral-400">
              About
            </p>
            <h2 className="mt-2 text-2xl font-semibold tracking-tight text-[#0B162C] dark:text-neutral-100">
              Quick handoffs between screens.
            </h2>
          </div>

          <div className="space-y-3 text-sm leading-relaxed text-[#5B6475] dark:text-neutral-400 md:col-span-7">
            <p>
              Move snippets, screenshots, or files between devices without
              signing in or emailing attachments to yourself.
            </p>
            <p>
              Every transfer gets a 6-digit code and expires after 1,000 seconds.
            </p>
          </div>
        </div>
      </section>

      <footer className="mt-auto border-t border-[#E2E6EE] bg-white dark:border-neutral-800 dark:bg-neutral-950">
        <div className="mx-auto flex max-w-5xl flex-col items-start justify-between gap-4 px-4 py-6 text-xs text-[#5B6475] dark:text-neutral-400 sm:flex-row sm:items-center sm:px-6">
          <div className="inline-flex items-center gap-2 text-[#0B162C] dark:text-neutral-100">
            <ClipBridgeMark className="h-4 w-4" />
            <span className="font-semibold">Sode-clipboard</span>
          </div>
          <p>Temporary cross-device clipboard.</p>
        </div>
      </footer>
    </>
  );
}
