import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { focusCanvas } from './canvasHandle';

/** A toolbar button that opens a menu below it. */
export function ToolMenu({
  label,
  title,
  name,
  children,
  className,
}: {
  /** What the button shows. */
  label: ReactNode;
  /** Its accessible name and tooltip. */
  title: string;
  /** The menu's name. */
  name: string;
  /** The menu's items; call close() after acting. */
  children: (close: () => void) => ReactNode;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const id = useId();
  const close = (refocus = true) => {
    setOpen(false);
    if (refocus) document.getElementById(id)?.focus();
  };

  useEffect(() => {
    if (!open) return;
    box.current
      ?.querySelector<HTMLElement>('[role="menu"] [role^="menuitem"], [role="menu"] input')
      ?.focus();
    const outside = (e: Event) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', outside, true);
    return () => document.removeEventListener('pointerdown', outside, true);
  }, [open]);

  return (
    <div className="tool" data-tool ref={box}>
      <button
        id={id}
        className={className}
        aria-haspopup="menu"
        aria-expanded={open}
        title={title}
        aria-label={title}
        tabIndex={-1}
        onClick={() => setOpen(!open)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            setOpen(true);
          }
        }}
      >
        {label}
        <span className="caret" aria-hidden>
          ▾
        </span>
      </button>
      {open && (
        <div
          className="tool-menu"
          role="menu"
          aria-label={name}
          onKeyDown={(e) => {
            e.stopPropagation();
            const items = [...e.currentTarget.querySelectorAll<HTMLElement>('[role^="menuitem"]')];
            const at = items.indexOf(document.activeElement as HTMLElement);
            const move = (to: number) => items[(to + items.length) % items.length]?.focus();
            if (e.key === 'ArrowDown') move(at + 1);
            else if (e.key === 'ArrowUp') move(at - 1);
            else if (e.key === 'ArrowRight' && at >= 0 && items[at]!.classList.contains('swatch'))
              move(at + 1);
            else if (e.key === 'ArrowLeft' && at >= 0 && items[at]!.classList.contains('swatch'))
              move(at - 1);
            else if (e.key === 'Home') move(0);
            else if (e.key === 'End') move(items.length - 1);
            else if (e.key === 'Escape' || e.key === 'Tab') close();
            else return;
            e.preventDefault();
          }}
        >
          {children(() => {
            // Done with the menu: back to the canvas, so Enter and Tab keep building.
            close(false);
            focusCanvas();
          })}
        </div>
      )}
    </div>
  );
}

export function Choice({
  checked,
  label,
  onSelect,
}: {
  checked: boolean;
  label: string;
  onSelect: () => void;
}) {
  return (
    <button role="menuitemradio" aria-checked={checked} tabIndex={-1} onClick={onSelect}>
      <span className="menu-check" aria-hidden>
        {checked ? '✓' : ''}
      </span>
      {label}
    </button>
  );
}
