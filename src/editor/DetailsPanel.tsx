import { X } from 'lucide-react';
import { useEffect, useMemo, useRef, type ComponentProps } from 'react';
import {
  BranchKind,
  DelayKind,
  HUBSPOT_LIMITS,
  LIMITS,
  stepKind,
  type FlowNodeData,
  type SheetData,
} from '../format';
import { findNode } from '../model/graph';
import { useActiveSheet, useEditor } from '../store/editorStore';
import { useUi } from '../store/uiStore';
import {
  closeDetails,
  linkTitleFor,
  linkToNewSheet,
  moveToContainer,
  openLinkedSheet,
  ungroupSelection,
} from './commands';
import { UrlField } from './UrlField';
import { containerIdOf, isContainer } from '../model/containers';
import {
  actionTypes,
  branchKindLabels,
  delayKindLabels,
  hubspotFieldLabel,
  hubspotFieldsOf,
  hubspotPlaceholder,
  type HubspotKey,
} from '../shared/hubspot';
import { nodeTypeInfo } from '../shared/theme';
import { usedElsewhere } from '../shared/workbookSummary';

const NEW_SHEET = '__new__';

/**
 * The details of one step: notes, HubSpot fields, links and what clients see. Opens only when
 * asked for (the selection toolbar, the right-click menu or Alt+Enter); type, color and text
 * size are in the selection toolbar, and labels are edited on the canvas.
 */
export function DetailsPanel() {
  const sheet = useActiveSheet();
  const open = useUi((s) => s.detailsOpen);
  const ids = useEditor((s) => s.selection);
  const node =
    sheet && ids.nodes.length === 1 && ids.edges.length === 0
      ? findNode(sheet, ids.nodes[0]!)
      : undefined;
  const panel = useRef<HTMLElement>(null);

  // Nothing (or several things) selected: the canvas gets the whole width back.
  useEffect(() => {
    if (open && !node) useUi.getState().set({ detailsOpen: false });
  }, [open, node]);
  // Opening it moves the keyboard to its first field.
  useEffect(() => {
    if (open) panel.current?.querySelector<HTMLElement>('textarea, input, select')?.focus();
  }, [open]);

  if (!open || !sheet || !node) return null;
  return (
    <aside
      ref={panel}
      className="details"
      aria-label="Details"
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          closeDetails();
        }
      }}
    >
      <header className="details-head">
        <div>
          <h2>
            {isContainer(node)
              ? node.containerStyle === 'lane'
                ? 'Swimlane'
                : 'Group'
              : nodeTypeInfo[stepKind(node)].label}
          </h2>
          <p className="details-label">{node.label || 'Untitled'}</p>
        </div>
        <button
          className="icon-button"
          onClick={closeDetails}
          title="Close (Esc)"
          aria-label="Close details"
        >
          <X size={16} aria-hidden />
        </button>
      </header>
      {isContainer(node) ? (
        <ContainerDetails key={node.id} node={node} sheet={sheet} edit={nodeEditor(node.id)} />
      ) : (
        <NodeDetails key={node.id} node={node} sheet={sheet} />
      )}
    </aside>
  );
}

type NodeEdit = (field: string, change: (node: FlowNodeData) => void, layout?: boolean) => void;

/** Edit a field of one node. Typing in one field is a single undo step. */
function nodeEditor(id: string): NodeEdit {
  return (field, change, layout = false) =>
    useEditor.getState().editSheet(
      (s) => {
        const node = findNode(s, id);
        if (node) change(node);
      },
      { merge: `field:${id}:${field}`, layout, anchor: id },
    );
}

const internalNotes = {
  label: 'Internal notes',
  hint: 'Never shared',
  field: 'internalNotes',
  rows: 3,
  placeholder: 'For your team only',
} as const;

/** A text box for something most steps don't have. Emptied, it leaves the file. */
function OptionalNote({
  label,
  hint,
  field,
  rows,
  placeholder,
  node,
  edit,
}: {
  label: string;
  /** Who gets to read it, shown whether or not it is filled in. */
  hint: string;
  field: 'internalNotes' | 'openQuestion';
  rows: number;
  placeholder: string;
  node: FlowNodeData;
  edit: NodeEdit;
}) {
  return (
    <label>
      <span className="label-row">
        {label} <span>{hint}</span>
      </span>
      <textarea
        rows={rows}
        value={node[field] ?? ''}
        maxLength={LIMITS[field]}
        placeholder={placeholder}
        onChange={(e) =>
          edit(
            field,
            (n) => {
              if (e.target.value) n[field] = e.target.value;
              else delete n[field];
            },
            true,
          )
        }
      />
    </label>
  );
}

function NodeDetails({ node, sheet }: { node: FlowNodeData; sheet: SheetData }) {
  const edit = nodeEditor(node.id);
  const sheets = useEditor((s) => s.doc?.file.sheets ?? []);
  const isHubspot = node.type.startsWith('hubspot.');
  const containers = sheet.nodes.filter(isContainer);

  return (
    <div className="details-body">
      <label>
        <span className="label-row">
          Notes <span>Clients see this</span>
        </span>
        <textarea
          aria-label="Notes"
          aria-description="Clients see this"
          rows={6}
          value={node.details}
          maxLength={LIMITS.details}
          placeholder="Details shown when someone clicks this step"
          onChange={(e) => edit('details', (n) => (n.details = e.target.value), true)}
        />
      </label>
      <OptionalNote
        label="Open question"
        hint="Clients see this"
        field="openQuestion"
        rows={2}
        placeholder="What still needs an answer?"
        node={node}
        edit={edit}
      />
      <OptionalNote {...internalNotes} node={node} edit={edit} />
      {isHubspot && <HubspotFields node={node} edit={edit} />}
      <UrlField
        label="Web link"
        hint="Clients see this"
        value={node.url}
        placeholder="https://app.hubspot.com/…"
        onChange={(url) =>
          edit(
            'url',
            (n) => {
              if (url) n.url = url;
              else delete n.url;
            },
            true,
          )
        }
      />
      <div className="link-field">
        <label>
          Links to sheet
          <select
            value={node.linkToSheetId ?? ''}
            onChange={(e) => {
              const value = e.target.value;
              if (value === NEW_SHEET) linkToNewSheet(node.id);
              else
                edit(
                  'link',
                  (n) => {
                    if (value) n.linkToSheetId = value;
                    else delete n.linkToSheetId;
                  },
                  true,
                );
            }}
          >
            <option value="">None</option>
            {sheets
              .filter((s) => s.id !== sheet.id)
              .map((s) => (
                <option key={s.id} value={s.id}>
                  {s.title}
                </option>
              ))}
            <option value={NEW_SHEET}>New sheet “{linkTitleFor(node.label)}”</option>
          </select>
        </label>
        {node.linkToSheetId && (
          <button onClick={() => openLinkedSheet(node.id)} title="Open the linked sheet">
            Open
          </button>
        )}
      </div>
      {containers.length > 0 && (
        <label>
          In group or swimlane
          <select
            value={containerIdOf(sheet, node) ?? ''}
            onChange={(e) => moveToContainer(node.id, e.target.value || null)}
          >
            <option value="">None</option>
            {containers.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label || (c.containerStyle === 'lane' ? 'Untitled lane' : 'Untitled group')}
              </option>
            ))}
          </select>
        </label>
      )}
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
        Hide the steps after this one until clients open them
      </label>
    </div>
  );
}

function ContainerDetails({
  node,
  sheet,
  edit,
}: {
  node: FlowNodeData;
  sheet: SheetData;
  edit: NodeEdit;
}) {
  const count = sheet.nodes.filter((n) => n.parentId === node.id).length;
  const lane = node.containerStyle === 'lane';
  return (
    <div className="details-body">
      <p className="hint">
        {count === 0
          ? 'Empty. Drag steps in, or press Enter to add one.'
          : `${count} step${count === 1 ? '' : 's'} inside. Press Enter to add another.`}
      </p>
      <label>
        Notes
        <textarea
          rows={4}
          value={node.details}
          maxLength={LIMITS.details}
          placeholder={`Details shown when someone clicks this ${lane ? 'lane' : 'group'}`}
          onChange={(e) => edit('details', (n) => (n.details = e.target.value))}
        />
      </label>
      <OptionalNote {...internalNotes} node={node} edit={edit} />
      <label>
        Style
        <select
          value={node.containerStyle ?? 'group'}
          onChange={(e) =>
            edit(
              'containerStyle',
              (n) => {
                if (e.target.value === 'lane') n.containerStyle = 'lane';
                else delete n.containerStyle;
              },
              true,
            )
          }
        >
          <option value="group">Group (box around the steps)</option>
          <option value="lane">Swimlane (full-width band)</option>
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
        Show this closed until clients open it
      </label>
      <p className="hint">
        Closed, a {lane ? 'swimlane' : 'group'} looks like a single step. Clients can open and close
        it.
      </p>
      <div className="actions">
        <button onClick={ungroupSelection} title="Remove the box, keep the steps (Ctrl/⌘+Shift+G)">
          Ungroup
        </button>
      </div>
    </div>
  );
}

/** A text field that suggests the names the workbook already uses in fields like it. */
function SuggestingInput({
  node,
  field,
  ...input
}: { node: FlowNodeData; field: HubspotKey } & ComponentProps<'input'>) {
  const file = useEditor((s) => s.doc?.file);
  const names = useMemo(() => (file ? usedElsewhere(file, node, field) : []), [file, node, field]);
  return (
    <>
      <input {...input} list={names.length ? `used-${field}` : undefined} />
      {names.length > 0 && (
        <datalist id={`used-${field}`}>
          {names.map((name) => (
            <option key={name} value={name} />
          ))}
        </datalist>
      )}
    </>
  );
}

function HubspotFields({ node, edit }: { node: FlowNodeData; edit: NodeEdit }) {
  const h = node.hubspot ?? {};
  const keys = hubspotFieldsOf(node);
  const set = (key: HubspotKey, value: string | boolean | undefined) =>
    edit(`hs:${key}`, (n) => {
      const next = { ...n.hubspot } as Record<string, unknown>;
      if (value === undefined || value === '') delete next[key];
      else next[key] = value;
      n.hubspot = next;
    });
  const text = (key: HubspotKey) => (h[key] as string | undefined) ?? '';
  const criteriaLabel =
    node.type === 'hubspot.trigger'
      ? 'Enrollment criteria'
      : node.type === 'hubspot.goal'
        ? 'Goal criteria'
        : 'Criteria';

  if (keys.length === 0) return null;
  return (
    <fieldset className="hubspot-fields">
      <legend>HubSpot</legend>
      {keys.map((key) => {
        switch (key) {
          case 'reenrollment':
            return (
              <label key={key} className="check">
                <input
                  type="checkbox"
                  checked={!!h.reenrollment}
                  onChange={(e) => set(key, e.target.checked)}
                />
                Records can enroll more than once
              </label>
            );
          case 'branchKind':
            return (
              <label key={key}>
                Branch type
                <select
                  value={h.branchKind ?? ''}
                  onChange={(e) => set(key, e.target.value || undefined)}
                >
                  <option value="">Not set</option>
                  {BranchKind.options.map((k) => (
                    <option key={k} value={k}>
                      {branchKindLabels[k]}
                    </option>
                  ))}
                </select>
              </label>
            );
          case 'delayKind':
            return (
              <label key={key}>
                Wait
                <select
                  value={h.delayKind ?? ''}
                  onChange={(e) => set(key, e.target.value || undefined)}
                >
                  <option value="">Not set</option>
                  {DelayKind.options.map((k) => (
                    <option key={k} value={k}>
                      {delayKindLabels[k]}
                    </option>
                  ))}
                </select>
              </label>
            );
          case 'criteria':
            return (
              <label key={key}>
                {criteriaLabel}
                <textarea
                  rows={3}
                  value={text(key)}
                  maxLength={HUBSPOT_LIMITS[key]}
                  placeholder="e.g. Lifecycle stage is Lead AND Country is US"
                  onChange={(e) => set(key, e.target.value)}
                />
              </label>
            );
          case 'actionType':
            return (
              <label key={key}>
                Action
                <input
                  list="hubspot-action-types"
                  value={text(key)}
                  maxLength={HUBSPOT_LIMITS[key]}
                  placeholder="Choose or type an action"
                  onChange={(e) => set(key, e.target.value)}
                />
                <datalist id="hubspot-action-types">
                  {actionTypes.map((a) => (
                    <option key={a} value={a} />
                  ))}
                </datalist>
              </label>
            );
          default:
            return (
              <label key={key}>
                {key === 'delay' ? 'How long' : hubspotFieldLabel(node, key)}
                <SuggestingInput
                  node={node}
                  field={key}
                  value={text(key)}
                  maxLength={HUBSPOT_LIMITS[key]}
                  placeholder={hubspotPlaceholder(node, key)}
                  onChange={(e) => set(key, e.target.value)}
                />
              </label>
            );
        }
      })}
    </fieldset>
  );
}
