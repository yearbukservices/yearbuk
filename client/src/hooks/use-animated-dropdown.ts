import { useCallback, useEffect, useRef, useState } from "react";

type DropdownKind = "notification" | "hamburger";

/**
 * Keeps a conditionally-rendered dropdown mounted long enough to play its exit
 * animation. The existing open/close state API remains unchanged for callers.
 */
export function useAnimatedDropdown(kind: DropdownKind) {
  const [isOpen, setIsOpen] = useState(false);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const attribute = `data-${kind}-dropdown-closing`;

  const setOpen = useCallback((next: boolean | ((current: boolean) => boolean)) => {
    const resolved = typeof next === "function" ? next(isOpen) : next;

    if (closeTimer.current) {
      clearTimeout(closeTimer.current);
      closeTimer.current = null;
    }

    if (resolved) {
      document.documentElement.removeAttribute(attribute);
      setIsOpen(true);
      return;
    }

    if (!isOpen) return;

    document.documentElement.setAttribute(attribute, "true");
    closeTimer.current = setTimeout(() => {
      setIsOpen(false);
      document.documentElement.removeAttribute(attribute);
      closeTimer.current = null;
    }, 110);
  }, [attribute, isOpen]);

  useEffect(() => () => {
    if (closeTimer.current) clearTimeout(closeTimer.current);
    document.documentElement.removeAttribute(attribute);
  }, [attribute]);

  return [isOpen, setOpen] as const;
}
