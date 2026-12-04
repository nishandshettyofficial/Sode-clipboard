import { AboutSection } from "@/components/AboutSection";
import { ClickSpark } from "@/components/ClickSpark";
import { ClipboardWorkspace } from "@/components/ClipboardWorkspace";
import { Header } from "@/components/Header";
import { HowItWorks } from "@/components/HowItWorks";
import { SmartAimingCursor } from "@/components/SmartAimingCursor";

const TRUST_INDICATORS = [
  "No sign-up required",
  "Temporary sharing",
  "Fast transfer",
] as const;

export default function Home() {
  return (
    <ClickSpark
      sparkColor="#0B162C"
      darkSurfaceSparkColor="#CBD5E1"
      sparkSize={9}
      sparkRadius={16}
      sparkCount={8}
      duration={320}
      className="bg-dot-grid flex min-h-full flex-col"
    >
      <SmartAimingCursor />
      <div id="home" className="relative z-10 flex min-h-full flex-col">
        <Header />

        <main className="flex-1">
          <section className="mx-auto max-w-5xl px-4 pb-10 pt-12 sm:px-6 sm:pt-16">
            <div className="mx-auto max-w-2xl text-center">
              <h1 className="text-3xl font-semibold tracking-tight text-[#0B162C] dark:text-slate-100 sm:text-5xl">
                Your clipboard, across devices.
              </h1>
              <p className="mt-4 text-base leading-relaxed text-[#5B6475] dark:text-slate-400 sm:text-lg">
                Transfer text, images, and files between any browser using a
                simple six-digit sharing code.
              </p>

              <ul className="mt-6 flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-xs font-medium text-[#5B6475] dark:text-slate-400">
                {TRUST_INDICATORS.map((item) => (
                  <li key={item} className="inline-flex items-center gap-2">
                    <span
                      aria-hidden="true"
                      className="h-1.5 w-1.5 rounded-full bg-[#0B162C] dark:bg-slate-300"
                    />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="mt-10">
              <ClipboardWorkspace />
            </div>
          </section>

          <HowItWorks />
          <AboutSection />
        </main>
      </div>
    </ClickSpark>
  );
}
