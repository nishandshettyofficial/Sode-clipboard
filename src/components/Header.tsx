"use client";

import { useState } from "react";
import { ClipBridgeMark, CloseIcon, MenuIcon } from "@/components/Icons";

const NAV_LINKS = [
  { label: "Home", href: "#home" },
  { label: "How it works", href: "#how-it-works" },
  { label: "About", href: "#about" },
] as const;

export function Header() {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  return (
    <header className="sticky top-0 z-30 border-b border-[#E2E6EE] bg-[#F7F8FA]/90 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-5xl items-center justify-between px-4 sm:px-6">
        <a
          href="#home"
          className="inline-flex items-center gap-2.5 text-[#0B162C] transition-opacity duration-150 hover:opacity-80"
        >
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#0B162C] text-white">
            <ClipBridgeMark className="h-4.5 w-4.5" />
          </span>
          <span className="text-[15px] font-semibold tracking-tight">
            ClipBridge
          </span>
        </a>

        <nav aria-label="Primary" className="hidden items-center gap-1 sm:flex">
          {NAV_LINKS.map((item) => (
            <a
              key={item.href}
              href={item.href}
              className="rounded-lg px-3 py-1.5 text-sm font-medium text-[#5B6475] transition-colors duration-150 hover:bg-[#ECEFF5] hover:text-[#0B162C]"
            >
              {item.label}
            </a>
          ))}
        </nav>

        <button
          type="button"
          onClick={() => setMobileMenuOpen((prev) => !prev)}
          aria-expanded={mobileMenuOpen}
          aria-controls={mobileMenuOpen ? "mobile-nav" : undefined}
          aria-label={mobileMenuOpen ? "Close navigation menu" : "Open navigation menu"}
          className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#E2E6EE] bg-white text-[#0B162C] transition-colors duration-150 hover:bg-[#F1F3F7] sm:hidden"
        >
          {mobileMenuOpen ? (
            <CloseIcon className="h-4.5 w-4.5" />
          ) : (
            <MenuIcon className="h-4.5 w-4.5" />
          )}
        </button>
      </div>

      {mobileMenuOpen ? (
        <nav
          id="mobile-nav"
          aria-label="Mobile"
          className="animate-panel-enter border-t border-[#E2E6EE] bg-white px-4 py-3 sm:hidden"
        >
          <div className="flex flex-col gap-1">
            {NAV_LINKS.map((item) => (
              <a
                key={item.href}
                href={item.href}
                onClick={() => setMobileMenuOpen(false)}
                className="rounded-lg px-3 py-2 text-sm font-medium text-[#0B162C] transition-colors duration-150 hover:bg-[#F1F3F7]"
              >
                {item.label}
              </a>
            ))}
          </div>
        </nav>
      ) : null}
    </header>
  );
}
