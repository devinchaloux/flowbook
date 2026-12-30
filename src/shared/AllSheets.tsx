import { Check, List, Search } from 'lucide-react';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { findSheets, markWords } from './sheetSearch';

interface Sheet {
  id: string;
  title: string;
}
interface Props {
  sheets: Sheet[];
  currentId: string | undefined;
  open: boolean;
  setOpen(open: boolean): void;
  /** Go to a sheet. The list has closed by then. */
  onPick(id: string): void;
  /** The keys that open the list, for the button's tip. */
  keys?: string;
  /** A few words after a sheet's name. */
  note?(id: string): string;
  /** One more thing to do with what was typed, after the sheets. */
  extra?(query: string): { label: string; run(): void } | null;
}

/** Says how many sheets there are, and opens a list of them to pick from or search by name. */
export function AllSheets(props: Props) {
  const { sheets, open, setOpen, keys } = props;
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const outside = (e: Event) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', outside, true);
    return () => document.removeEventListener('pointerdown', outside, true);
  }, [open, setOpen]);

  return (
    <div ref={root} className="all-sheets">
      <button
        ref={button}
        className="all-sheets-button"
        aria-haspopup="dialog"
        aria-expanded={open}
        title={`See every sheet, or find one by name${keys ? ` (${keys})` : ''}`}
        onClick={() => setOpen(!open)}
      >
        <List size={15} aria-hidden />
        {sheets.length} sheets
      </button>
      {open && (
        <SheetList
          {...props}
          onLeave={() => {
            setOpen(false);
            button.current?.focus();
          }}
        />
      )}
    </div>
  );
}

function SheetList({
  sheets,
  currentId,
  setOpen,
  onPick,
  note,
  extra,
  onLeave,
}: Props & { onLeave(): void }) {
  const [query, setQuery] = useState('');
  // The row the arrow keys are on. The list opens on the sheet on screen.
  const [at, setAt] = useState(() =>
    Math.max(
      sheets.findIndex((s) => s.id === currentId),
      0,
    ),
  );
  const list = useRef<HTMLUListElement>(null);
  const id = useId();
  const found = useMemo(() => findSheets(sheets, query), [sheets, query]);
  const more = useMemo(() => (query.trim() ? extra?.(query.trim()) : null), [extra, query]);
  const count = found.length + (more ? 1 : 0);

  useEffect(() => {
    list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [at, query]);

  const choose = (row: number) => {
    const sheet = found[row];
    if (!sheet && !(more && row === found.length)) return;
    setOpen(false);
    if (sheet) onPick(sheet.id);
    else more!.run();
  };

  const row = (index: number) => ({
    id: `${id}-${index}`,
    role: 'option',
    'aria-selected': index === at,
    onPointerMove: () => setAt(index),
    onClick: () => choose(index),
  });

  return (
    <div
      className="sheet-list"
      role="dialog"
      aria-label="All sheets"
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.nativeEvent.isComposing) return;
        if (e.key === 'ArrowDown' && count) setAt((at + 1) % count);
        else if (e.key === 'ArrowUp' && count) setAt((at - 1 + count) % count);
        else if (e.key === 'Enter') choose(at);
        else if (e.key === 'Escape' || e.key === 'Tab') onLeave();
        else return;
        e.preventDefault();
      }}
    >
      <div className="sheet-list-search">
        <Search size={15} aria-hidden />
        <input
          autoFocus
          role="combobox"
          aria-label="Find a sheet"
          aria-expanded
          aria-autocomplete="list"
          aria-controls={`${id}-list`}
          aria-activedescendant={count ? `${id}-${at}` : undefined}
          placeholder="Find a sheet"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setAt(0);
          }}
        />
      </div>
      {found.length === 0 && (
        <p className="sheet-list-none" role="status">
          No sheet has that name.
        </p>
      )}
      <ul ref={list} id={`${id}-list`} role="listbox" aria-label="Sheets" hidden={!count}>
        {found.map((sheet, index) => {
          const current = sheet.id === currentId;
          return (
            <li key={sheet.id} {...row(index)} className={current ? 'current' : undefined}>
              <span className="mark">
                {current && <Check size={15} role="img" aria-label="On screen" />}
              </span>
              <span className="name">
                {markWords(sheet.title, query).map(({ text, hit }, i) =>
                  hit ? <mark key={i}>{text}</mark> : text,
                )}
              </span>
              {note && <span className="note">{note(sheet.id)}</span>}
            </li>
          );
        })}
        {more && (
          <li {...row(found.length)} className="extra">
            <span className="mark">
              <Search size={14} aria-hidden />
            </span>
            <span className="name">{more.label}</span>
          </li>
        )}
      </ul>
    </div>
  );
}
