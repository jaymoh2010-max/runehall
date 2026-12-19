import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";

export interface TokenMenuItem {
  key: string;
  label: string;
  icon?: ReactNode;
  disabled?: boolean;
  title?: string;
  onSelect: () => void;
}

export interface TokenMenuSection {
  key: string;
  label: string;
  danger?: boolean;
  items: TokenMenuItem[];
}

/**
 * Right-click menu for a map token. Opens at the pointer, clamps itself to
 * the viewport, supports arrow-key navigation, and closes on Escape, Tab, an
 * outside pointer press, or after choosing an item.
 */
export function TokenContextMenu({
  title,
  x,
  y,
  sections,
  onClose,
}: {
  title: string;
  x: number;
  y: number;
  sections: TokenMenuSection[];
  onClose: () => void;
}) {
  const menuRef = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState({ left: x, top: y });

  useLayoutEffect(() => {
    const menu = menuRef.current;
    if (!menu) return;
    const rect = menu.getBoundingClientRect();
    setPosition({
      left: Math.max(8, Math.min(x, window.innerWidth - rect.width - 8)),
      top: Math.max(8, Math.min(y, window.innerHeight - rect.height - 8)),
    });
  }, [x, y]);

  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) onClose();
    };
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape") return;
      // Mark Escape handled so the table does not also clear its selection.
      event.preventDefault();
      event.stopPropagation();
      onClose();
    };
    const onBlur = () => onClose();
    window.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("blur", onBlur);
    window.addEventListener("resize", onBlur);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("blur", onBlur);
      window.removeEventListener("resize", onBlur);
    };
  }, [onClose]);

  const menuItems = () =>
    Array.from(
      menuRef.current?.querySelectorAll<HTMLButtonElement>("[role='menuitem']:not(:disabled)") ?? []
    );

  useEffect(() => {
    menuItems()[0]?.focus();
  }, []);

  const onMenuKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const items = menuItems();
    if (!items.length) return;
    const index = items.indexOf(document.activeElement as HTMLButtonElement);
    let next: number | null = null;
    if (event.key === "ArrowDown") next = index < 0 ? 0 : (index + 1) % items.length;
    else if (event.key === "ArrowUp")
      next = index < 0 ? items.length - 1 : (index - 1 + items.length) % items.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = items.length - 1;
    else if (event.key === "Tab") {
      onClose();
      return;
    }
    if (next === null) return;
    event.preventDefault();
    event.stopPropagation();
    items[next].focus();
  };

  const visible = sections.filter((section) => section.items.length);
  return (
    <div
      ref={menuRef}
      className="token-context-menu"
      role="menu"
      aria-label={`${title} actions`}
      style={{ left: position.left, top: position.top }}
      onKeyDown={onMenuKeyDown}
      onContextMenu={(event) => event.preventDefault()}
    >
      <div className="token-context-menu-title" aria-hidden="true">
        {title}
      </div>
      {visible.map((section) => (
        <div
          key={section.key}
          role="group"
          aria-label={section.label}
          className={`initiative-menu-section${section.danger ? " is-danger" : ""}`}
        >
          <div className="initiative-menu-label" aria-hidden="true">
            {section.label}
          </div>
          {section.items.map((item) => (
            <button
              key={item.key}
              type="button"
              role="menuitem"
              tabIndex={-1}
              disabled={item.disabled}
              title={item.title}
              onClick={() => {
                onClose();
                item.onSelect();
              }}
            >
              {item.icon}
              <span>{item.label}</span>
            </button>
          ))}
        </div>
      ))}
    </div>
  );
}
