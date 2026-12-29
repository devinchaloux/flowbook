import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { IconName } from '../shared/iconPaths';
import { Icon } from '../shared/icons';
import { focusCanvas } from './canvasHandle';

/** The gap between a menu and its button, plus a little space to the canvas's edge. */
const MENU_ROOM = 14;

/** A toolbar button that opens a menu below it. */
export function ToolMenu({
  label,
  title,
  name,
  children,
  className,
  menuClass = '',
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
  menuClass?: string;
}) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const id = useId();
  const close = (refocus = true) => {
    setOpen(false);
    if (refocus) document.getElementById(id)?.focus();
  };

  // Open upwards, or from the right edge, where the canvas ends below or beside the menu.
  useLayoutEffect(() => {
    if (!open) return;
    const menu = box.current?.querySelector<HTMLElement>(':scope > .tool-menu');
    const canvas = box.current?.closest('.canvas');
    if (!menu || !canvas) return;
    let last = '';
    let frame = 0;
    const place = () => {
      frame = requestAnimationFrame(place);
      const tool = box.current?.getBoundingClientRect();
      if (!tool) return;
      const area = canvas.getBoundingClientRect();
      // The toolbar moves while the view is still sliding to a new step: place the menu again.
      const at = [tool.left, tool.top, area.top, area.right, area.bottom].join();
      if (at === last) return;
      last = at;
      menu.style.maxHeight = '';
      const { width, height } = menu.getBoundingClientRect();
      // Below the button if it fits there, else on the side with more room, scrolling if need be.
      const below = area.bottom - tool.bottom - MENU_ROOM;
      const above = tool.top - area.top - MENU_ROOM;
      const up = height > below && above > below;
      menu.classList.toggle('opens-up', up);
      if (height > Math.max(below, above)) menu.style.maxHeight = `${Math.max(below, above)}px`;
      menu.classList.toggle('from-right', tool.left + width + 8 > area.right);
    };
    place();
    return () => cancelAnimationFrame(frame);
  }, [open]);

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
          className={`tool-menu ${menuClass}`.trim()}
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
  icon,
  picture,
  onSelect,
}: {
  checked: boolean;
  label: string;
  icon?: IconName | null;
  /** A small drawing of the choice, in place of an icon. */
  picture?: ReactNode;
  onSelect: () => void;
}) {
  return (
    <button role="menuitemradio" aria-checked={checked} tabIndex={-1} onClick={onSelect}>
      <span className="menu-check" aria-hidden>
        {checked ? '✓' : ''}
      </span>
      {icon && <Icon name={icon} />}
      {picture}
      {label}
    </button>
  );
}
