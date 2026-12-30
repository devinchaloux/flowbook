import { X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { stepKind, type FlowbookFile, type SheetData } from '../format';
import { downloadBlob, exportFileName, sheetImage } from '../export/imageExport';
import { stepNumbers } from '../model/stepNumbers';
import { defaultCollapsed, searchSheet } from '../model/visibility';
import { brandStyle } from '../shared/brand';
import { AllSheets } from '../shared/AllSheets';
import { SheetMeta } from '../shared/SheetMeta';
import { TabStrip } from '../shared/TabStrip';
import { hubspotEntries, hubspotFieldLabel } from '../shared/hubspot';
import { showsLegend } from '../shared/legendEntries';
import { SummaryDialog } from '../shared/SummaryDialog';
import { assetsOf, openQuestionsOf } from '../shared/workbookSummary';
import { nodeTypeInfo } from '../shared/theme';
import { webLinkName } from '../shared/webLink';
import { ViewerCanvas } from './ViewerCanvas';
import { goBack, openWithHistory } from './sheetHistory';
import { activeSheet, useLegendOpen, useViewer } from './viewerStore';

export function ViewerApp({ file }: { file: FlowbookFile }) {
  const loaded = useViewer((s) => s.file);
  useEffect(() => openWithHistory(file), [file]);
  useEffect(() => {
    document.title = file.workbook.title;
  }, [file]);
  const theme = file.workbook.theme;
  const { title, client, clientLogo } = file.workbook;
  // One sheet with the workbook's name shows that name once, over the diagram.
  const named = file.sheets.length > 1 || file.sheets[0]?.title !== title;
  const bare = !named && !client && !clientLogo && !theme?.logo && !theme?.name;
  if (loaded !== file) return null;

  return (
    <div className="viewer" style={brandStyle(theme) as CSSProperties}>
      <header
        className={`viewer-header ${theme?.header === 'brand' ? 'brand' : 'light'}${bare ? ' bare' : ''}`}
      >
        {(theme?.logo || theme?.name) && (
          <div className="brand-mark">
            {theme.logo && <img src={theme.logo} alt={theme.name || 'Logo'} />}
            {theme.name && !theme.logo && <span>{theme.name}</span>}
          </div>
        )}
        <div className="titles">
          {named && <strong>{title}</strong>}
          {client && <span className="client">{client}</span>}
        </div>
        {clientLogo && <img className="client-logo" src={clientLogo} alt="Client logo" />}
      </header>
      <SheetTabs />
      <Workspace />
    </div>
  );
}

function SheetTabs() {
  const file = useViewer((s) => s.file)!;
  const current = useViewer((s) => activeSheet(s)?.id);
  const showSheet = useViewer((s) => s.showSheet);
  const [listOpen, setListOpen] = useState(false);
  if (file.sheets.length < 2) return null;
  const focusTab = (id: string) => document.getElementById(`tab-${id}`)?.focus();
  const onKeyDown = (e: React.KeyboardEvent<HTMLElement>) => {
    const at = file.sheets.findIndex((s) => s.id === current);
    const last = file.sheets.length - 1;
    const to = {
      ArrowRight: at === last ? 0 : at + 1,
      ArrowLeft: at === 0 ? last : at - 1,
      Home: 0,
      End: last,
    }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    const id = file.sheets[to]!.id;
    showSheet(id);
    focusTab(id);
  };
  return (
    <nav className="viewer-tabs" aria-label="Sheets">
      <AllSheets
        sheets={file.sheets}
        currentId={current}
        open={listOpen}
        setOpen={setListOpen}
        onPick={(id) => {
          showSheet(id);
          focusTab(id);
        }}
      />
      <TabStrip activeKey={current ?? ''} role="tablist" aria-label="Sheets" onKeyDown={onKeyDown}>
        {file.sheets.map((sheet) => (
          <button
            key={sheet.id}
            id={`tab-${sheet.id}`}
            role="tab"
            aria-selected={sheet.id === current}
            aria-controls="sheet-panel"
            // One tab stop for the row; arrow keys move between sheets.
            tabIndex={sheet.id === current ? 0 : -1}
            className={sheet.id === current ? 'active' : ''}
            onClick={() => showSheet(sheet.id)}
          >
            {sheet.title}
          </button>
        ))}
      </TabStrip>
    </nav>
  );
}

function Workspace() {
  const file = useViewer((s) => s.file)!;
  const sheet = useViewer((s) => activeSheet(s))!;
  const selected = useViewer((s) => s.selected);
  const titles = useMemo(() => new Map(file.sheets.map((s) => [s.id, s.title])), [file]);
  const back = useViewer((s) => s.back);
  const backTitle = back ? titles.get(back.sheetId) : undefined;
  return (
    <main className={`viewer-main${selected ? ' with-details' : ''}`}>
      <div
        className="viewer-column"
        id="sheet-panel"
        {...(file.sheets.length > 1 && { role: 'tabpanel', 'aria-labelledby': `tab-${sheet.id}` })}
      >
        <SheetMeta
          sheet={sheet}
          back={backTitle !== undefined ? { title: backTitle, onClick: goBack } : undefined}
        />
        <Toolbar />
        <ViewerCanvas sheet={sheet} sheetTitles={titles} />
      </div>
      {selected && <Details id={selected} />}
    </main>
  );
}

function Toolbar() {
  const sheet = useViewer((s) => activeSheet(s))!;
  const file = useViewer((s) => s.file)!;
  const query = useViewer((s) => s.query);
  const match = useViewer((s) => s.match);
  const { setQuery, nextMatch, expandAll, collapseAll, select } = useViewer.getState();
  const count = useMemo(() => searchSheet(sheet, query).length, [sheet, query]);
  const search = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement).closest('input, textarea, select');
      if (e.key === '/' && !typing) {
        e.preventDefault();
        search.current?.focus();
      } else if (e.key === 'Escape' && !typing) select(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [select]);

  return (
    <div className="viewer-toolbar" role="toolbar" aria-label="View">
      <div className="search">
        <input
          ref={search}
          type="search"
          placeholder="Search this sheet"
          aria-label="Search this sheet"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') nextMatch(e.shiftKey ? -1 : 1);
            if (e.key === 'Escape') setQuery('');
          }}
        />
        {query.trim() && (
          <span className="count" aria-live="polite">
            {count ? `${match + 1} of ${count}` : 'No matches'}
          </span>
        )}
      </div>
      <div className="tools">
        <button onClick={expandAll}>Expand all</button>
        <button onClick={collapseAll}>Collapse all</button>
        <LegendButton sheet={sheet} />
        <SummaryButton file={file} />
        <button onClick={() => window.print()}>Print / Save as PDF</button>
        <SavePicture />
      </div>
      {file.exportedAt && (
        <span className="snapshot">
          Read-only snapshot, {new Date(file.exportedAt).toLocaleDateString()}
        </span>
      )}
    </div>
  );
}

/** Shows or hides what the colors mean. */
function LegendButton({ sheet }: { sheet: SheetData }) {
  const open = useLegendOpen(sheet);
  if (!showsLegend(sheet)) return null;
  return (
    <button
      className={open ? 'on' : ''}
      aria-pressed={open}
      onClick={() => useViewer.getState().showLegend(!open)}
      title="What the colors mean"
    >
      Legend
    </button>
  );
}

/** Opens the workbook summary, when it says more than the one sheet on screen does. */
function SummaryButton({ file }: { file: FlowbookFile }) {
  const [open, setOpen] = useState(false);
  const useful = useMemo(
    () => file.sheets.length > 1 || openQuestionsOf(file).length > 0 || assetsOf(file).length > 0,
    [file],
  );
  if (!useful) return null;
  return (
    <>
      <button onClick={() => setOpen(true)}>Summary</button>
      {open && (
        <SummaryDialog
          file={file}
          onOpen={useViewer.getState().goTo}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}

/** A PNG of the sheet as it is now: the branches and groups open or closed as on screen. */
function SavePicture() {
  const [state, setState] = useState<'idle' | 'busy' | 'failed'>('idle');
  const save = async () => {
    const s = useViewer.getState();
    const sheet = activeSheet(s);
    if (!s.file || !sheet) return;
    setState('busy');
    try {
      const collapsed = s.collapsed[sheet.id] ?? defaultCollapsed(sheet);
      const blob = await sheetImage(s.file, sheet, { kind: 'collapsed', collapsed }, 'png');
      downloadBlob(blob, exportFileName([s.file.workbook.title, sheet.title], 'png'));
      setState('idle');
    } catch {
      setState('failed');
    }
  };
  return (
    <button
      onClick={() => void save()}
      disabled={state === 'busy'}
      title="Save a picture of this sheet as it is shown now"
    >
      {state === 'busy'
        ? 'Saving…'
        : state === 'failed'
          ? 'Couldn’t save, try again'
          : 'Save picture'}
    </button>
  );
}

function Details({ id }: { id: string }) {
  const sheet = useViewer((s) => activeSheet(s))!;
  const file = useViewer((s) => s.file)!;
  const { select, followLink } = useViewer.getState();
  const node = sheet.nodes.find((n) => n.id === id);
  if (!node) return null;
  const linked = file.sheets.find((s) => s.id === node.linkToSheetId);
  const fields = hubspotEntries(node);
  const number = stepNumbers(sheet).get(id);
  const nothing = !node.openQuestion && !node.details && !fields.length && !node.url && !linked;
  return (
    <aside className="viewer-details" aria-label="Step details">
      <div className="details-head">
        <span className="type">
          {number !== undefined && `Step ${number} · `}
          {nodeTypeInfo[stepKind(node)].label}
        </span>
        <button className="close" onClick={() => select(null)} aria-label="Close details">
          <X size={16} aria-hidden />
        </button>
      </div>
      <h2>{node.label || 'Untitled'}</h2>
      {node.openQuestion && (
        <p className="question">
          <strong>Open question</strong>
          {node.openQuestion}
        </p>
      )}
      {node.details && <p className="notes">{node.details}</p>}
      {fields.length > 0 && (
        <dl className="fields">
          {fields.map(([key, value]) => (
            <div key={key}>
              <dt>{hubspotFieldLabel(node, key)}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      )}
      {nothing && <p className="nothing">Nothing more is noted on this step.</p>}
      {node.url && (
        <p className="web-link">
          <a href={node.url} target="_blank" rel="noreferrer noopener" title={node.url}>
            Open in {webLinkName(node.url)}
          </a>
        </p>
      )}
      {linked && (
        <button className="primary" onClick={() => followLink(node.id)}>
          Open “{linked.title}”
        </button>
      )}
    </aside>
  );
}
