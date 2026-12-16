import { useEffect, useRef, useState } from 'react';
import { useUi } from '../store/uiStore';

const TEAM_GUIDE = 'https://github.com/devinchaloux/flowbook/blob/main/docs/TEAM_GUIDE.md';

/** The "?" button: keyboard shortcuts, the team guide and diagnostics. */
export function HelpMenu() {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    wrap.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
    const outside = (e: Event) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', outside, true);
    return () => document.removeEventListener('pointerdown', outside, true);
  }, [open]);

  const choose = (action: () => void) => () => {
    setOpen(false);
    action();
  };

  function onKeyDown(e: React.KeyboardEvent) {
    if (!open) return;
    const items = [...(wrap.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];
    const at = items.indexOf(document.activeElement as HTMLElement);
    const move = (to: number) => items[(to + items.length) % items.length]?.focus();
    if (e.key === 'ArrowDown') move(at + 1);
    else if (e.key === 'ArrowUp') move(at - 1);
    else if (e.key === 'Escape') {
      setOpen(false);
      button.current?.focus();
    } else if (e.key === 'Tab') setOpen(false);
    else return;
    e.preventDefault();
    e.stopPropagation();
  }

  return (
    <div className="menu-wrap" ref={wrap} onKeyDown={onKeyDown}>
      <button
        ref={button}
        className="help"
        aria-label="Help"
        aria-haspopup="menu"
        aria-expanded={open}
        title="Help"
        onClick={() => setOpen(!open)}
      >
        ?
      </button>
      {open && (
        <div className="dropdown" role="menu" aria-label="Help">
          <button
            role="menuitem"
            tabIndex={-1}
            onClick={choose(() => useUi.getState().set({ shortcutsOpen: true }))}
          >
            <span>Keyboard shortcuts</span>
            <kbd className="menu-key" aria-hidden>
              ?
            </kbd>
          </button>
          <a
            role="menuitem"
            tabIndex={-1}
            href={TEAM_GUIDE}
            target="_blank"
            rel="noreferrer"
            onClick={() => setOpen(false)}
          >
            Team guide
          </a>
          <div role="separator" className="menu-separator" />
          <button
            role="menuitem"
            tabIndex={-1}
            onClick={choose(() => useUi.getState().set({ diagnosticsOpen: true }))}
          >
            Diagnostics…
          </button>
          <a
            role="menuitem"
            tabIndex={-1}
            href={`${import.meta.env.BASE_URL}third-party-notices.txt`}
            target="_blank"
            rel="noreferrer"
            onClick={() => setOpen(false)}
          >
            Third-party notices
          </a>
        </div>
      )}
    </div>
  );
}
