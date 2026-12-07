import { useEffect } from "react";

const nativeButtons = "button, input:is([type=button], [type=submit], [type=reset], [type=image]), summary";
const actionRoles = ":is([role=button], button[role=combobox], [role=tab], [role=switch], [role=menuitem], [role=menuitemcheckbox], [role=menuitemradio])";
const buttonLinks = "a.inline-flex.justify-center:is(.rounded-md, .rounded-lg, .rounded-xl, .rounded-full)";
const buttonControls = `${nativeButtons}, .waveos-button, [data-button-press], ${actionRoles}, ${buttonLinks}`;

/** One listener also reaches raw controls, links styled as buttons, and menu portals. */
export function ButtonPressRipple() {
  useEffect(() => {
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const effects = new Map<HTMLElement, () => void>();
    const lastPress = new WeakMap<HTMLElement, number>();

    function eligibleButton(event: Event) {
      if (motion.matches || !event.isTrusted) return null;
      const target = event.target instanceof Element ? event.target.closest(buttonControls) : null;
      if (!(target instanceof HTMLElement)) return null;
      if (target.matches(":disabled, [disabled]") || target.closest('[aria-disabled="true"], [inert]')) return null;
      return target;
    }

    function showRipple(button: HTMLElement, pointer?: MouseEvent) {
      const now = performance.now();
      if (now - (lastPress.get(button) ?? -Infinity) < 80) return;
      const rect = button.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      lastPress.set(button, now);

      const x = pointer ? Math.max(0, Math.min(pointer.clientX - rect.left, rect.width)) : rect.width / 2;
      const y = pointer ? Math.max(0, Math.min(pointer.clientY - rect.top, rect.height)) : rect.height / 2;
      const diameter = Math.min(192, 2 * Math.hypot(Math.max(x, rect.width - x), Math.max(y, rect.height - y)));
      const appearance = getComputedStyle(button);
      const overlay = document.createElement("span");
      overlay.className = "waveos-press-ripple";
      overlay.setAttribute("aria-hidden", "true");
      Object.assign(overlay.style, {
        top: `${rect.top}px`, left: `${rect.left}px`,
        width: `${rect.width}px`, height: `${rect.height}px`,
        borderRadius: appearance.borderRadius, color: appearance.color,
      });

      const ring = document.createElement("span");
      Object.assign(ring.style, { top: `${y}px`, left: `${x}px`, width: `${diameter}px` });
      overlay.append(ring);
      (button.closest("dialog[open]") ?? document.body).append(overlay);

      function remove() {
        window.clearTimeout(timeout);
        effects.delete(overlay);
        overlay.remove();
      }

      const timeout = window.setTimeout(remove, 650);
      effects.set(overlay, remove);
      ring.addEventListener("animationend", remove, { once: true });
    }

    function click(event: MouseEvent) {
      const button = eligibleButton(event);
      if (button) showRipple(button, event.detail > 0 ? event : undefined);
    }

    function keydown(event: KeyboardEvent) {
      if (event.repeat || (event.key !== "Enter" && event.key !== " ")) return;
      const button = eligibleButton(event);
      if (!button || button.matches("a[href], [draggable=true]")) return;
      if (button.matches(nativeButtons) && !button.matches("button[data-state][aria-haspopup]")) return;
      showRipple(button);
    }

    function clearRipples() {
      for (const remove of effects.values()) remove();
    }

    document.addEventListener("click", click, true);
    document.addEventListener("keydown", keydown, true);
    window.addEventListener("scroll", clearRipples, true);
    window.addEventListener("resize", clearRipples);
    motion.addEventListener("change", clearRipples);
    return () => {
      document.removeEventListener("click", click, true);
      document.removeEventListener("keydown", keydown, true);
      window.removeEventListener("scroll", clearRipples, true);
      window.removeEventListener("resize", clearRipples);
      motion.removeEventListener("change", clearRipples);
      clearRipples();
    };
  }, []);

  return null;
}
