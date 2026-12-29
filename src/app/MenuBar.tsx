import { Fragment, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { focusCanvas } from '../editor/canvasHandle';
import { Icon } from '../shared/icons';
import { useEditor } from '../store/editorStore';
import { appMenus, type MenuDef, type MenuEntry } from './menus';

/** Enabled items in an open menu, in order. */
function itemsIn(menu: HTMLElement | null): HTMLElement[] {
  return [
    ...(menu?.querySelectorAll<HTMLElement>(
      '[role^="menuitem"]:not([disabled]):not([aria-disabled="true"])',
    ) ?? []),
  ];
}

/**
 * The app bar's menus: File, Edit, View, Insert, Arrange and Help, each command with its
 * shortcut. Works like a desktop menu bar: arrow keys move along the bar and through a menu,
 * Enter runs a command, Esc closes. F10 moves to the bar.
 */
export function MenuBar({ onNeedFileInput }: { onNeedFileInput: () => void }) {
  // With no workbook open, only File and Help have anything to offer.
  const hasDoc = useEditor((s) => s.doc !== null);
  const menus = useMemo(
    () => appMenus(onNeedFileInput).filter((m) => hasDoc || m.name === 'File' || m.name === 'Help'),
    [onNeedFileInput, hasDoc],
  );
  const [open, setOpen] = useState<number | null>(null);
  // Which menu button takes Tab focus (the bar has one tab stop).
  const [current, setCurrent] = useState(0);
  const bar = useRef<HTMLDivElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  // Whether a menu opened from the keyboard should focus its last item instead of its first.
  const focusLast = useRef(false);

  const buttons = () => [
    ...(bar.current?.querySelectorAll<HTMLElement>(':scope > .menubar-item > button') ?? []),
  ];

  // Focus the first (or last) item when a menu opens; close it on a click elsewhere.
  useEffect(() => {
    if (open === null) return;
    const items = itemsIn(menu.current);
    (focusLast.current ? items.at(-1) : items[0])?.focus();
    focusLast.current = false;
    const outside = (e: Event) => {
      if (!bar.current?.contains(e.target as Node)) setOpen(null);
    };
    document.addEventListener('pointerdown', outside, true);
    return () => document.removeEventListener('pointerdown', outside, true);
  }, [open]);

  // F10 goes to the menu bar, as in desktop apps.
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== 'F10' || e.ctrlKey || e.metaKey || e.altKey) return;
      e.preventDefault();
      buttons()[0]?.focus();
      setCurrent(0);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  function show(index: number, last = false) {
    const next = (index + menus.length) % menus.length;
    setCurrent(next);
    focusLast.current = last;
    setOpen(next);
  }
  function close(refocus: boolean) {
    const at = open ?? current;
    setOpen(null);
    if (refocus) buttons()[at]?.focus();
  }

  function onBarKey(e: KeyboardEvent, index: number) {
    const move = (to: number) => {
      const next = (to + menus.length) % menus.length;
      setCurrent(next);
      buttons()[next]?.focus();
    };
    if (e.key === 'ArrowRight') move(index + 1);
    else if (e.key === 'ArrowLeft') move(index - 1);
    else if (e.key === 'Home') move(0);
    else if (e.key === 'End') move(menus.length - 1);
    else if (e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ') show(index);
    else if (e.key === 'ArrowUp') show(index, true);
    else if (e.key === 'Escape') focusCanvas();
    else return;
    e.preventDefault();
    e.stopPropagation();
  }

  function onMenuKey(e: KeyboardEvent) {
    const items = itemsIn(menu.current);
    const at = items.indexOf(document.activeElement as HTMLElement);
    const focus = (i: number) => items[(i + items.length) % items.length]?.focus();
    if (e.key === 'ArrowDown') focus(at + 1);
    else if (e.key === 'ArrowUp') focus(at - 1);
    else if (e.key === 'Home') focus(0);
    else if (e.key === 'End') focus(items.length - 1);
    else if (e.key === 'ArrowRight') show(current + 1);
    else if (e.key === 'ArrowLeft') show(current - 1);
    else if (e.key === 'Escape') close(true);
    else if (e.key === 'Tab') {
      setOpen(null);
      return;
    } else {
      // Typing a letter jumps to the next item that starts with it.
      if (e.key.length !== 1 || e.ctrlKey || e.metaKey || e.altKey) return;
      const letter = e.key.toLowerCase();
      const after = [...items.slice(at + 1), ...items.slice(0, at + 1)];
      after.find((el) => el.textContent?.trim().toLowerCase().startsWith(letter))?.focus();
    }
    e.preventDefault();
    e.stopPropagation();
  }

  /** Close the menu and put focus back where the work is (the canvas), then act. */
  function run(action: () => unknown) {
    setOpen(null);
    if (document.querySelector('.canvas')) focusCanvas();
    else buttons()[current]?.focus();
    void action();
  }

  return (
    <div className="menubar" role="menubar" aria-label="Menu" ref={bar}>
      {menus.map((def, i) => (
        <div className="menubar-item" key={def.name}>
          <button
            role="menuitem"
            aria-haspopup="menu"
            aria-expanded={open === i}
            tabIndex={i === current ? 0 : -1}
            className={open === i ? 'open' : undefined}
            onClick={() => (open === i ? close(false) : show(i))}
            onPointerEnter={() => open !== null && open !== i && show(i)}
            onKeyDown={(e) => onBarKey(e, i)}
          >
            {def.name}
          </button>
          {open === i && (
            <div
              className="dropdown app-menu"
              role="menu"
              aria-label={def.name}
              ref={menu}
              onKeyDown={onMenuKey}
            >
              <MenuItems def={def} run={run} />
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

/** A menu's entries; a heading starts a labelled group, up to the next heading or separator. */
function MenuItems({ def, run }: { def: MenuDef; run: (action: () => unknown) => void }) {
  const groups: { label?: string; entries: MenuEntry[] }[] = [{ entries: [] }];
  for (const entry of def.items()) {
    if (entry.kind === 'heading') groups.push({ label: entry.label, entries: [] });
    else if (entry.kind === 'separator' && groups.at(-1)!.label) groups.push({ entries: [entry] });
    else groups.at(-1)!.entries.push(entry);
  }
  const drawn = groups.map((group, g) => {
    const items = group.entries.map((entry, i) => <Entry key={i} entry={entry} run={run} />);
    if (!group.label) return <Fragment key={`g${g}`}>{items}</Fragment>;
    return (
      <div role="group" aria-label={group.label} data-group={group.label} key={`g${g}`}>
        <div className="menu-heading" aria-hidden>
          {group.label}
        </div>
        {items}
      </div>
    );
  });
  // Several lists of step types sit side by side, so the menu fits a laptop's screen.
  const lists = groups.flatMap(({ label, entries }, g) =>
    label && entries.every((e) => e.kind === 'command' && e.icon) ? [g] : [],
  );
  if (lists.length < 2) return drawn;
  return (
    <>
      {drawn.slice(0, lists[0])}
      <div className="step-types">{drawn.slice(lists[0], lists.at(-1)! + 1)}</div>
      {drawn.slice(lists.at(-1)! + 1)}
    </>
  );
}

function Entry({ entry, run }: { entry: MenuEntry; run: (action: () => unknown) => void }) {
  if (entry.kind === 'separator') return <div role="separator" className="menu-separator" />;
  if (entry.kind === 'heading') return null;
  if (entry.kind === 'link')
    return (
      <a
        role="menuitem"
        tabIndex={-1}
        href={entry.href}
        target="_blank"
        rel="noreferrer"
        onClick={() => run(() => undefined)}
      >
        {entry.label}
      </a>
    );
  const checkable = entry.checked !== undefined;
  return (
    <button
      role={entry.oneOf ? 'menuitemradio' : checkable ? 'menuitemcheckbox' : 'menuitem'}
      aria-checked={checkable ? entry.checked : undefined}
      aria-keyshortcuts={entry.keys}
      disabled={entry.disabled}
      tabIndex={-1}
      onPointerEnter={entry.prepare}
      onFocus={entry.prepare}
      onClick={() => run(entry.run)}
    >
      <span className="menu-check" aria-hidden>
        {entry.icon ? <Icon name={entry.icon} /> : entry.checked ? '✓' : ''}
      </span>
      <span>{entry.label}</span>
      {entry.keys && (
        <kbd className="menu-key" aria-hidden>
          {entry.keys}
        </kbd>
      )}
    </button>
  );
}
