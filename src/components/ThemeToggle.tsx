"use client";

import { useEffect, useSyncExternalStore } from "react";

const STORAGE_KEY = "clipbridge-theme";
const THEME_EVENT = "clipbridge-theme-change";

function subscribe(callback: () => void): () => void {
  window.addEventListener(THEME_EVENT, callback);
  window.addEventListener("storage", callback);
  return () => {
    window.removeEventListener(THEME_EVENT, callback);
    window.removeEventListener("storage", callback);
  };
}

function getSnapshot(): boolean {
  return document.documentElement.classList.contains("dark");
}

function getServerSnapshot(): boolean {
  return false;
}

export function ThemeToggle() {
  const isDark = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);

  useEffect(() => {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    const prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
    const shouldBeDark = saved ? saved === "dark" : prefersDark;
    document.documentElement.classList.toggle("dark", shouldBeDark);
    window.dispatchEvent(new Event(THEME_EVENT));
  }, []);

  const handleToggle = () => {
    const nextDark = !isDark;
    document.documentElement.classList.toggle("dark", nextDark);
    window.localStorage.setItem(STORAGE_KEY, nextDark ? "dark" : "light");
    window.dispatchEvent(new Event(THEME_EVENT));
  };

  return (
    <button
      type="button"
      role="switch"
      aria-checked={isDark}
      aria-label={isDark ? "Switch to light mode" : "Switch to dark mode"}
      onClick={handleToggle}
      className="theme-switch-track shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0B162C] dark:focus-visible:outline-slate-200"
    >
      <span className="theme-switch-thumb" aria-hidden="true">
        {isDark ? (
          <svg viewBox="0 0 16 16" fill="none" className="h-3 w-3">
            <path
              d="M12.5 9.8A4.8 4.8 0 0 1 6.2 3.5a4.8 4.8 0 1 0 6.3 6.3Z"
              stroke="currentColor"
              strokeWidth="1.4"
              strokeLinejoin="round"
            />
          </svg>
        ) : (
          <svg viewBox="0 0 16 16" fill="none" className="h-3 w-3">
            <circle cx="8" cy="8" r="2.6" stroke="currentColor" strokeWidth="1.4" />
            <path
              d="M8 2.2v1.2M8 12.6v1.2M2.2 8h1.2M12.6 8h1.2M3.9 3.9l.85.85M11.25 11.25l.85.85M12.1 3.9l-.85.85M4.75 11.25l-.85.85"
              stroke="currentColor"
              strokeWidth="1.3"
              strokeLinecap="round"
            />
          </svg>
        )}
      </span>
    </button>
  );
}
