import { useState } from 'react';
import { SheetKind, SheetStatus, type SheetData } from '../format';
import { legendEntries } from '../shared/legendEntries';
import { paletteNames } from '../shared/theme';
import { useEditor } from '../store/editorStore';
import { tidyUp } from './commands';

/** The Sheet tab of Settings: how the sheet is laid out and what readers see about it. */
export function SheetSettings({ sheet }: { sheet: SheetData }) {
  const [urlError, setUrlError] = useState(false);
  const [urlText, setUrlText] = useState(sheet.metadata.sourceUrl ?? '');
  const edit = (field: string, change: (s: SheetData) => void) =>
    useEditor.getState().editSheet(change, { merge: `sheet:${sheet.id}:${field}` });
  const kindLabels: Record<SheetKind, string> = {
    flowchart: 'Flowchart',
    decisionTree: 'Decision tree',
    hubspotWorkflow: 'HubSpot workflow',
  };
  const statusLabels: Record<SheetStatus, string> = {
    live: 'Live',
    draft: 'Draft',
    proposed: 'Proposed',
    deprecated: 'Deprecated',
  };

  return (
    <div className="settings-body">
      <label>
        Title
        <input
          value={sheet.title}
          onChange={(e) => edit('title', (s) => (s.title = e.target.value))}
        />
      </label>
      <label>
        Kind
        <select
          value={sheet.kind}
          onChange={(e) => edit('kind', (s) => (s.kind = e.target.value as SheetKind))}
        >
          {SheetKind.options.map((k) => (
            <option key={k} value={k}>
              {kindLabels[k]}
            </option>
          ))}
        </select>
      </label>
      <div className="row">
        <label>
          Layout
          <select
            value={sheet.layoutMode}
            onChange={(e) => {
              const mode = e.target.value as SheetData['layoutMode'];
              edit('layoutMode', (s) => (s.layoutMode = mode));
              if (mode === 'tidy') tidyUp();
            }}
          >
            <option value="tidy">Tidy (automatic)</option>
            <option value="freeform">Freeform</option>
          </select>
        </label>
        <label>
          Direction
          <select
            value={sheet.layoutDirection}
            onChange={(e) => {
              edit(
                'direction',
                (s) => (s.layoutDirection = e.target.value as SheetData['layoutDirection']),
              );
              tidyUp();
            }}
          >
            <option value="down">Top to bottom</option>
            <option value="right">Left to right</option>
          </select>
        </label>
      </div>
      <p className="hint">
        {sheet.layoutMode === 'tidy'
          ? 'Steps arrange themselves as you build. Drag a step onto another to move it there, or along its row to reorder.'
          : 'Drag steps anywhere. Tidy up arranges them once.'}
      </p>
      <h3>Client view</h3>
      <label>
        Start with branches
        <select
          value={sheet.collapseBelowLevel ?? ''}
          onChange={(e) =>
            edit('collapse', (s) => {
              const level = Number(e.target.value);
              if (level) s.collapseBelowLevel = level;
              else delete s.collapseBelowLevel;
            })
          }
        >
          <option value="">All open</option>
          {[1, 2, 3, 4, 5].map((level) => (
            <option key={level} value={level}>
              Closed after level {level}
            </option>
          ))}
        </select>
      </label>
      <p className="hint">
        Clients start with an overview and open branches themselves. To close a single step’s
        branch, select it and tick “Start collapsed for clients”.
      </p>
      <LegendSettings sheet={sheet} edit={edit} />
      <h3>Header shown to readers</h3>
      <label>
        Status
        <select
          value={sheet.metadata.status ?? ''}
          onChange={(e) =>
            edit('status', (s) => {
              const v = e.target.value as SheetStatus | '';
              if (v) s.metadata.status = v;
              else delete s.metadata.status;
            })
          }
        >
          <option value="">Not set</option>
          {SheetStatus.options.map((k) => (
            <option key={k} value={k}>
              {statusLabels[k]}
            </option>
          ))}
        </select>
      </label>
      <label>
        Owner
        <input
          value={sheet.metadata.owner ?? ''}
          onChange={(e) =>
            edit('owner', (s) => {
              if (e.target.value) s.metadata.owner = e.target.value;
              else delete s.metadata.owner;
            })
          }
        />
      </label>
      <label>
        Last reviewed
        <input
          type="date"
          value={sheet.metadata.lastReviewed ?? ''}
          onChange={(e) =>
            edit('reviewed', (s) => {
              if (e.target.value) s.metadata.lastReviewed = e.target.value;
              else delete s.metadata.lastReviewed;
            })
          }
        />
      </label>
      <label>
        Source link
        <input
          value={urlText}
          placeholder="https://app.hubspot.com/workflows/…"
          aria-invalid={urlError}
          onChange={(e) => {
            const text = e.target.value.trim();
            setUrlText(e.target.value);
            const valid = !text || (/^https?:\/\//i.test(text) && URL.canParse(text));
            setUrlError(!valid);
            if (valid)
              edit('url', (s) => {
                if (text) s.metadata.sourceUrl = text;
                else delete s.metadata.sourceUrl;
              });
          }}
        />
        {urlError && <span className="field-error">Enter a full link starting with https://</span>}
      </label>
      <label>
        Summary
        <textarea
          rows={4}
          value={sheet.metadata.summary ?? ''}
          onChange={(e) =>
            edit('summary', (s) => {
              if (e.target.value) s.metadata.summary = e.target.value;
              else delete s.metadata.summary;
            })
          }
        />
      </label>
    </div>
  );
}

function LegendSettings({
  sheet,
  edit,
}: {
  sheet: SheetData;
  edit: (field: string, change: (s: SheetData) => void) => void;
}) {
  const entries = legendEntries(sheet);
  if (entries.length < 2) return null;
  return (
    <>
      <h3>Legend</h3>
      <label className="check">
        <input
          type="checkbox"
          checked={!sheet.legend?.hidden}
          onChange={(e) =>
            edit('legendHidden', (s) => {
              const legend = { ...s.legend };
              if (e.target.checked) delete legend.hidden;
              else legend.hidden = true;
              s.legend = legend;
            })
          }
        />
        Show the color legend
      </label>
      {!sheet.legend?.hidden && (
        <div className="legend-names">
          {entries.map((entry) => (
            <label key={entry.color} className="legend-name">
              <span className={`legend-swatch color-${entry.color}`} aria-hidden />
              <span className="sr-only">Legend name for {paletteNames[entry.color]}</span>
              <input
                value={sheet.legend?.labels?.[entry.color] ?? ''}
                placeholder={entry.defaultLabel}
                onChange={(e) =>
                  edit(`legend:${entry.color}`, (s) => {
                    const labels = { ...s.legend?.labels };
                    if (e.target.value) labels[entry.color] = e.target.value;
                    else delete labels[entry.color];
                    s.legend = { ...s.legend, labels };
                  })
                }
              />
            </label>
          ))}
        </div>
      )}
    </>
  );
}
