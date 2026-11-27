"use client";

import { useEffect } from "react";
import { Moon, Sun } from "lucide-react";

export function ThemeToggle() {
  useEffect(() => {
    const savedTheme = window.localStorage.getItem("arqo-theme");
    const initialTheme =
      savedTheme === "light" || savedTheme === "dark"
        ? savedTheme
        : window.matchMedia("(prefers-color-scheme: dark)").matches
          ? "dark"
          : "light";
    document.documentElement.dataset.theme = initialTheme;
  }, []);

  function toggleTheme() {
    const nextTheme =
      document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = nextTheme;
    window.localStorage.setItem("arqo-theme", nextTheme);
  }

  return (
    <button
      aria-label="تبديل الوضع الفاتح والداكن"
      className="theme-toggle"
      onClick={toggleTheme}
      type="button"
    >
      <Sun aria-hidden="true" className="theme-icon-light" size={17} />
      <Moon aria-hidden="true" className="theme-icon-dark" size={17} />
      <span>تبديل المظهر</span>
    </button>
  );
}
