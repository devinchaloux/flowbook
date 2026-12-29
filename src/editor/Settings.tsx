import { useEffect, useRef, useState, type CSSProperties } from 'react';
import type { BrandThemeData, WorkbookData } from '../format';
import { BrandFont, HeaderStyle, LIMITS } from '../format';
import { brandStyle, fontNames } from '../shared/brand';
import { typefaceIds, typefaceOf, typefaces } from '../shared/typefaces';
import { emptyBrand, readDefaultBrand, saveDefaultBrand } from '../store/brandDefault';
import { useActiveSheet, useEditor } from '../store/editorStore';
import { useUi, type SettingsTab } from '../store/uiStore';
import { SheetSettings } from './SheetSettings';

const MAX_LOGO_SIDE = 400;

/** Shrink an uploaded logo to a small PNG data URI so it fits in the workbook file. */
async function logoToDataUri(file: File): Promise<string> {
  if (file.type === 'image/svg+xml') {
    const text = await file.text();
    return `data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(text)))}`;
  }
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, MAX_LOGO_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/png');
}

const tabs: { id: SettingsTab; label: string }[] = [
  { id: 'workbook', label: 'Workbook' },
  { id: 'sheet', label: 'Sheet' },
  { id: 'branding', label: 'Branding' },
];

/** All the settings in one place: the workbook, the sheet on screen, and your branding. */
export function Settings() {
  const tab = useUi((s) => s.settingsOpen) || 'workbook';
  const workbook = useEditor((s) => s.doc?.file.workbook);
  const sheet = useActiveSheet();
  const dialog = useRef<HTMLDialogElement>(null);
  const tabRefs = useRef<Partial<Record<SettingsTab, HTMLButtonElement | null>>>({});
  const close = () => useUi.getState().set({ settingsOpen: false });
  const show = (id: SettingsTab) => useUi.getState().set({ settingsOpen: id });

  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  if (!workbook) return null;
  const edit = (field: string, change: (w: WorkbookData) => void) =>
    useEditor.getState().edit((f) => change(f.workbook), { merge: `workbook:${field}` });

  return (
    <dialog ref={dialog} className="settings" onClose={close} aria-label="Settings">
      <h2>Settings</h2>
      <div
        className="tabs"
        role="tablist"
        aria-label="Settings"
        onKeyDown={(e) => {
          const at = tabs.findIndex((t) => t.id === tab);
          const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
          if (!step) return;
          e.preventDefault();
          const next = tabs[(at + step + tabs.length) % tabs.length]!.id;
          show(next);
          tabRefs.current[next]?.focus();
        }}
      >
        {tabs.map((t) => (
          <button
            key={t.id}
            ref={(el) => void (tabRefs.current[t.id] = el)}
            role="tab"
            id={`settings-tab-${t.id}`}
            aria-selected={tab === t.id}
            aria-controls={`settings-panel-${t.id}`}
            tabIndex={tab === t.id ? 0 : -1}
            onClick={() => show(t.id)}
          >
            {t.id === 'sheet' && sheet ? `Sheet: ${sheet.title || 'Untitled'}` : t.label}
          </button>
        ))}
      </div>
      <div
        className="tab-panel"
        role="tabpanel"
        id={`settings-panel-${tab}`}
        aria-labelledby={`settings-tab-${tab}`}
      >
        {tab === 'workbook' && <WorkbookTab workbook={workbook} edit={edit} />}
        {tab === 'sheet' && sheet && <SheetSettings key={sheet.id} sheet={sheet} />}
        {tab === 'branding' && <BrandSection theme={workbook.theme} edit={edit} />}
      </div>
      <div className="actions end">
        <button className="primary" onClick={() => dialog.current?.close()}>
          Done
        </button>
      </div>
    </dialog>
  );
}

function WorkbookTab({ workbook, edit }: { workbook: WorkbookData; edit: Edit }) {
  return (
    <div className="settings-body">
      <label>
        Title
        <input
          value={workbook.title}
          maxLength={LIMITS.workbookTitle}
          onChange={(e) => edit('title', (w) => (w.title = e.target.value))}
        />
      </label>
      <label>
        Client
        <input
          value={workbook.client}
          maxLength={LIMITS.client}
          onChange={(e) => edit('client', (w) => (w.client = e.target.value))}
        />
      </label>
      <label>
        Description
        <textarea
          rows={3}
          value={workbook.description}
          maxLength={LIMITS.description}
          onChange={(e) => edit('description', (w) => (w.description = e.target.value))}
        />
      </label>
      <LogoField
        label="Client logo"
        alt="Client logo"
        value={workbook.clientLogo}
        hint="None. Shown on the client view and PDF cover."
        onChange={(uri) =>
          edit('logo', (w) => {
            if (uri) w.clientLogo = uri;
            else delete w.clientLogo;
          })
        }
      />
    </div>
  );
}

type Edit = (field: string, change: (w: WorkbookData) => void) => void;

function LogoField({
  label,
  alt,
  value,
  hint,
  onChange,
}: {
  label: string;
  alt: string;
  value: string | undefined;
  hint: string;
  onChange: (uri: string | undefined) => void;
}) {
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="logo-field">
      <span>{label}</span>
      {value ? (
        <img src={value} alt={alt} className="logo-preview" />
      ) : (
        <span className="muted">{hint}</span>
      )}
      <div className="actions">
        <label className="button">
          {value ? 'Replace…' : 'Upload…'}
          <input
            type="file"
            accept="image/png,image/jpeg,image/svg+xml,image/webp"
            hidden
            aria-label={`${label} file`}
            onChange={async (e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (!file) return;
              try {
                const uri = await logoToDataUri(file);
                if (uri.length > 1_000_000)
                  throw new Error('That image is too large. Use one under about 700 KB.');
                setError(null);
                onChange(uri);
              } catch (err) {
                setError(err instanceof Error ? err.message : String(err));
              }
            }}
          />
        </label>
        {value && <button onClick={() => onChange(undefined)}>Remove</button>}
      </div>
      {error && <span className="field-error">{error}</span>}
    </div>
  );
}

/** How client deliverables look: the brand of whoever is sharing, not the client's. */
function BrandSection({ theme, edit }: { theme: BrandThemeData | undefined; edit: Edit }) {
  const [note, setNote] = useState<string | null>(null);
  const current = theme ?? emptyBrand();
  const set = (field: keyof BrandThemeData, change: (t: BrandThemeData) => void) =>
    edit(`brand:${field}`, (w) => {
      w.theme ??= emptyBrand();
      change(w.theme);
    });
  const saved = readDefaultBrand();
  const typeface = typefaceOf(current);
  // The computer's own fonts other than the standard one look different on each computer, so
  // they are only offered to workbooks that already use one.
  const computerFonts = BrandFont.options.filter(
    (f) => f === 'system' || (!typeface && f === current.font),
  );

  return (
    <div className="settings-body brand">
      <p className="hint">
        Your branding on client deliverables: the HTML file, links and PDFs. The font shows on your
        canvas too.
      </p>
      <label>
        Name
        <input
          value={current.name}
          maxLength={LIMITS.brandName}
          placeholder="Your company or team"
          onChange={(e) => set('name', (t) => (t.name = e.target.value))}
        />
      </label>
      <LogoField
        label="Your logo"
        alt="Brand logo"
        value={current.logo}
        hint="None. The name is shown instead."
        onChange={(uri) =>
          set('logo', (t) => {
            if (uri) t.logo = uri;
            else delete t.logo;
          })
        }
      />
      <div className="row">
        <label>
          Main color
          <input
            type="color"
            value={current.primary}
            onChange={(e) => set('primary', (t) => (t.primary = e.target.value))}
          />
        </label>
        <label>
          Header color
          <select
            value={current.header}
            onChange={(e) => set('header', (t) => (t.header = HeaderStyle.parse(e.target.value)))}
          >
            <option value="light">White</option>
            <option value="brand">Main color</option>
          </select>
        </label>
        <label>
          Font
          <select
            value={typeface ?? current.font}
            onChange={(e) => {
              const picked = e.target.value;
              set('typeface', (t) => {
                const system = BrandFont.safeParse(picked);
                t.font = system.success ? system.data : 'system';
                if (system.success) delete t.typeface;
                else t.typeface = picked;
              });
              // Text takes more or less room now, so every sheet is laid out again.
              useEditor.getState().relayoutSheets();
            }}
          >
            {computerFonts.map((f) => (
              <option key={f} value={f}>
                {fontNames[f]}
              </option>
            ))}
            {typefaceIds.map((id) => (
              <option key={id} value={id}>
                {typefaces[id].name}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div
        className={`brand-preview ${current.header}`}
        style={brandStyle(current) as CSSProperties}
        aria-label="Header preview"
      >
        {current.logo ? (
          <img src={current.logo} alt="" />
        ) : (
          <strong>{current.name || 'Your name'}</strong>
        )}
        <span>Workbook title</span>
      </div>
      <div className="actions">
        <button
          onClick={() =>
            setNote(
              saveDefaultBrand(current)
                ? 'New workbooks will start with this branding.'
                : 'Couldn’t save it in this browser.',
            )
          }
        >
          Use for my new workbooks
        </button>
        {saved && !theme && (
          <button onClick={() => set('name', (t) => Object.assign(t, saved))}>
            Apply my saved branding
          </button>
        )}
      </div>
      {note && <p className="hint">{note}</p>}
    </div>
  );
}
