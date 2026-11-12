"use client";

import { useEffect } from "react";

const RIPPLE_SELECTOR = ".button";
const NAV_SELECTOR = ".nav-item";

export function InteractiveLayer() {
  useEffect(() => {
    function handlePointerDown(event: PointerEvent) {
      const target = event.target as Element | null;
      const button = target?.closest<HTMLElement>(RIPPLE_SELECTOR);
      if (!button || button.matches(":disabled")) return;

      const rect = button.getBoundingClientRect();
      const ripple = document.createElement("span");
      ripple.className = "ripple";
      ripple.style.left = `${event.clientX - rect.left}px`;
      ripple.style.top = `${event.clientY - rect.top}px`;
      button.appendChild(ripple);
      ripple.addEventListener("animationend", () => ripple.remove());
    }

    function handleClick(event: MouseEvent) {
      const target = event.target as Element | null;
      const item = target?.closest<HTMLElement>(NAV_SELECTOR);
      if (!item) return;

      document
        .querySelectorAll<HTMLElement>(`${NAV_SELECTOR}.active`)
        .forEach((link) => link.classList.remove("active"));
      item.classList.add("active");
    }

    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("click", handleClick);

    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("click", handleClick);
    };
  }, []);

  return null;
}
