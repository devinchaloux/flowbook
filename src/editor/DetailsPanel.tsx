import { useState } from 'react';
import {
  NodeType,
  SheetKind,
  SheetStatus,
  type FlowEdgeData,
  type FlowNodeData,
  type SheetData,
} from '../format';
import { findNode } from '../model/graph';
import { useActiveSheet, useEditor } from '../store/editorStore';
import { tidyUp } from './commands';
import { defaultColor, nodeTypeInfo, paletteColors, paletteNames } from '../shared/theme';

/** Right-hand panel: details of the selected step or connector, or of the sheet. */
export function DetailsPanel() {
  const sheet = useActiveSheet();
  const selection = useEditor((s) => s.selection);
  if (!sheet) return null;

  const nodes = selection.nodes
    .map((id) => findNode(sheet, id))
    .filter((n): n is FlowNodeData => !!n);
  const edges = selection.edges
    .map((id) => sheet.edges.find((e) => e.id === id))
    .filter((e): e is FlowEdgeData => !!e);

  return (
    <aside className="details" aria-label="Details">
      {nodes.length === 1 && edges.length === 0 ? (
        <NodeDetails key={nodes[0]!.id} node={nodes[0]!} sheet={sheet} />
      ) : nodes.length === 0 && edges.length === 1 ? (
        <EdgeDetails key={edges[0]!.id} edge={edges[0]!} />
      ) : nodes.length > 1 ? (
        <MultiDetails nodes={nodes} />
      ) : (
        <SheetDetails key={sheet.id} sheet={sheet} />
      )}
    </aside>
  );
}

/** Edit a field of one node. Typing in one field is a single undo step. */
function useNodeEdit(id: string) {
  return (field: string, change: (node: FlowNodeData) => void, layout = false) =>
    useEditor.getState().editSheet(
      (s) => {
        const node = findNode(s, id);
        if (node) change(node);
      },
      { merge: `field:${id}:${field}`, layout, anchor: id },
    );
}

function NodeDetails({ node, sheet }: { node: FlowNodeData; sheet: SheetData }) {
  const edit = useNodeEdit(node.id);
  const sheets = useEditor((s) => s.doc?.file.sheets ?? []);
  const isHubspot = node.type.startsWith('hubspot.');
  const color = node.style?.color ?? defaultColor(node.type);

  return (
    <div className="details-body">
      <h2>Step</h2>
      <label>
        Type
        <select
          value={node.type}
          onChange={(e) => edit('type', (n) => (n.type = e.target.value as NodeType), true)}
        >
          {(['Shapes', 'HubSpot'] as const).map((group) => (
            <optgroup key={group} label={group}>
              {NodeType.options
                .filter((t) => nodeTypeInfo[t].group === group)
                .map((t) => (
                  <option key={t} value={t}>
                    {nodeTypeInfo[t].label}
                  </option>
                ))}
            </optgroup>
          ))}
        </select>
      </label>
      <label>
        Label
        <textarea
          rows={2}
          value={node.label}
          onChange={(e) => edit('label', (n) => (n.label = e.target.value), true)}
        />
      </label>
      <label>
        Notes
        <textarea
          rows={5}
          value={node.details}
          placeholder="Details shown when someone clicks this step"
          onChange={(e) => edit('details', (n) => (n.details = e.target.value), true)}
        />
      </label>
      <fieldset className="swatches">
        <legend>Color</legend>
        {paletteColors.map((c) => (
          <button
            key={c}
            className={`swatch color-${c}${c === color ? ' active' : ''}`}
            aria-label={paletteNames[c]}
            aria-pressed={c === color}
            title={paletteNames[c]}
            onClick={() =>
              edit('color', (n) => {
                n.style = { ...n.style, color: c };
              })
            }
          />
        ))}
      </fieldset>
      {isHubspot && <HubspotFields node={node} edit={edit} />}
      <label>
        Links to sheet
        <select
          value={node.linkToSheetId ?? ''}
          onChange={(e) =>
            edit(
              'link',
              (n) => {
                if (e.target.value) n.linkToSheetId = e.target.value;
                else delete n.linkToSheetId;
              },
              true,
            )
          }
        >
          <option value="">None</option>
          {sheets
            .filter((s) => s.id !== sheet.id)
            .map((s) => (
              <option key={s.id} value={s.id}>
                {s.title}
              </option>
            ))}
        </select>
      </label>
      <label className="check">
        <input
          type="checkbox"
          checked={!!node.defaultCollapsed}
          onChange={(e) =>
            edit('collapsed', (n) => {
              if (e.target.checked) n.defaultCollapsed = true;
              else delete n.defaultCollapsed;
            })
          }
        />
        Start collapsed for clients
      </label>
    </div>
  );
}

function HubspotFields({
  node,
  edit,
}: {
  node: FlowNodeData;
  edit: (field: string, change: (node: FlowNodeData) => void) => void;
}) {
  const fields = [
    ['objectType', 'Object type', 'Contact, Company, Deal…'],
    ['actionType', 'Action type', 'Set property, Create task…'],
    ['property', 'Property', 'Internal name, e.g. lifecyclestage'],
    ['value', 'Value', ''],
    ['criteria', 'Criteria', 'Enrollment or branch criteria'],
  ] as const;
  return (
    <fieldset className="hubspot-fields">
      <legend>HubSpot</legend>
      {fields.map(([key, label, placeholder]) => (
        <label key={key}>
          {label}
          {key === 'criteria' ? (
            <textarea
              rows={3}
              value={node.hubspot?.[key] ?? ''}
              placeholder={placeholder}
              onChange={(e) => edit(`hs:${key}`, (n) => setHubspot(n, key, e.target.value))}
            />
          ) : (
            <input
              value={node.hubspot?.[key] ?? ''}
              placeholder={placeholder}
              onChange={(e) => edit(`hs:${key}`, (n) => setHubspot(n, key, e.target.value))}
            />
          )}
        </label>
      ))}
      {node.type === 'hubspot.trigger' && (
        <label className="check">
          <input
            type="checkbox"
            checked={!!node.hubspot?.reenrollment}
            onChange={(e) =>
              edit('hs:reenrollment', (n) => {
                n.hubspot = { ...n.hubspot, reenrollment: e.target.checked };
              })
            }
          />
          Re-enrollment on
        </label>
      )}
    </fieldset>
  );
}

function setHubspot(
  node: FlowNodeData,
  key: 'objectType' | 'actionType' | 'property' | 'value' | 'criteria',
  value: string,
) {
  const next = { ...node.hubspot };
  if (value) next[key] = value;
  else delete next[key];
  node.hubspot = next;
}

function EdgeDetails({ edge }: { edge: FlowEdgeData }) {
  const edit = (field: string, change: (e: FlowEdgeData) => void, layout = false) =>
    useEditor.getState().editSheet(
      (s) => {
        const target = s.edges.find((x) => x.id === edge.id);
        if (target) change(target);
      },
      { merge: `edge:${edge.id}:${field}`, layout },
    );
  return (
    <div className="details-body">
      <h2>Connector</h2>
      <label>
        Label
        <input
          value={edge.label ?? ''}
          placeholder="e.g. Yes, No, Lifecycle = MQL"
          onChange={(e) =>
            edit(
              'label',
              (x) => {
                if (e.target.value) x.label = e.target.value;
                else delete x.label;
              },
              true,
            )
          }
        />
      </label>
      <label>
        Line
        <select
          value={edge.style?.line ?? 'solid'}
          onChange={(e) =>
            edit('line', (x) => (x.style = { ...x.style, line: e.target.value as 'solid' }))
          }
        >
          <option value="solid">Solid</option>
          <option value="dashed">Dashed</option>
          <option value="dotted">Dotted</option>
        </select>
      </label>
      <label>
        Shape
        <select
          value={edge.style?.shape ?? 'orthogonal'}
          onChange={(e) =>
            edit('shape', (x) => (x.style = { ...x.style, shape: e.target.value as 'orthogonal' }))
          }
        >
          <option value="orthogonal">Right angles</option>
          <option value="straight">Straight</option>
          <option value="curved">Curved</option>
        </select>
      </label>
    </div>
  );
}

function MultiDetails({ nodes }: { nodes: FlowNodeData[] }) {
  const ids = new Set(nodes.map((n) => n.id));
  const editAll = (change: (n: FlowNodeData) => void, layout = false) =>
    useEditor.getState().editSheet(
      (s) => {
        for (const n of s.nodes) if (ids.has(n.id)) change(n);
      },
      { layout },
    );
  return (
    <div className="details-body">
      <h2>{nodes.length} steps selected</h2>
      <label>
        Type
        <select
          value=""
          onChange={(e) =>
            e.target.value && editAll((n) => (n.type = e.target.value as NodeType), true)
          }
        >
          <option value="">Change all to…</option>
          {NodeType.options.map((t) => (
            <option key={t} value={t}>
              {nodeTypeInfo[t].group === 'HubSpot' ? 'HubSpot: ' : ''}
              {nodeTypeInfo[t].label}
            </option>
          ))}
        </select>
      </label>
      <fieldset className="swatches">
        <legend>Color</legend>
        {paletteColors.map((c) => (
          <button
            key={c}
            className={`swatch color-${c}`}
            aria-label={paletteNames[c]}
            title={paletteNames[c]}
            onClick={() => editAll((n) => (n.style = { ...n.style, color: c }))}
          />
        ))}
      </fieldset>
    </div>
  );
}

function SheetDetails({ sheet }: { sheet: SheetData }) {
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
    <div className="details-body">
      <h2>Sheet</h2>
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
          ? 'Steps arrange themselves as you build. Switch to Freeform to drag them.'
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
