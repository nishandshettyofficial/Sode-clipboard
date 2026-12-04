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
    const shouldBeDark = saved === "dark";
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
      className="theme-switch-track shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0B162C] dark:focus-visible:outline-neutral-200"
    >
      <span className="theme-switch-slot" aria-hidden="true">
        <span className="theme-switch-glow" />
        <span className="theme-switch-thumb">
          <span className="theme-switch-dimple" />
          <span className="theme-switch-dimple" />
        </span>
      </span>
    </button>
  );
}
