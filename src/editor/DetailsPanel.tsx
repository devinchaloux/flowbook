import { Eye, LockKeyhole, X } from 'lucide-react';
import { useEffect, useMemo, useRef, type ComponentProps, type ReactNode } from 'react';
import {
  BranchKind,
  DelayKind,
  HUBSPOT_LIMITS,
  LIMITS,
  type FlowNodeData,
  type SheetData,
} from '../format';
import { findNode } from '../model/graph';
import { useActiveSheet, useEditor } from '../store/editorStore';
import { useUi } from '../store/uiStore';
import { focusCanvas } from './canvasHandle';
import {
  closeDetails,
  linkTitleFor,
  linkToNewSheet,
  moveToContainer,
  openLinkedSheet,
  ungroupSelection,
} from './commands';
import { NotesList } from './NotesList';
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
import { stepTypeName } from '../shared/stepLabel';
import { usedElsewhere } from '../shared/workbookSummary';

const NEW_SHEET = '__new__';

/**
 * Beside the canvas, the notes and details of whichever step is selected. It stays open until
 * it is closed, and is there again next time. Type, color and text size are in the selection
 * toolbar, and labels are edited on the canvas.
 */
export function DetailsPanel() {
  const sheet = useActiveSheet();
  const open = useUi((s) => s.detailsOpen);
  const ids = useEditor((s) => s.selection);
  const node =
    sheet && ids.nodes.length === 1 && ids.edges.length === 0
      ? findNode(sheet, ids.nodes[0]!)
      : undefined;
  const forTeam = useUi((s) => !s.barsHidden);
  const asked = useUi((s) => s.detailsAsked);
  const panel = useRef<HTMLElement>(null);

  // Asked for a step's notes: the keyboard goes there. Following the selection leaves it alone.
  useEffect(() => {
    if (asked) panel.current?.querySelector<HTMLElement>('textarea')?.focus();
  }, [asked]);

  if (!open || !sheet) return null;
  const { nodes, edges } = ids;
  const title = node
    ? stepTypeName(node)
    : nodes.length + edges.length > 1
      ? `${nodes.length + edges.length} selected`
      : edges.length
        ? 'Connector'
        : 'Notes and details';
  return (
    <aside
      ref={panel}
      className="details"
      aria-label="Notes and details"
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          focusCanvas();
        } else if (e.key === 'Enter' && e.altKey) {
          e.preventDefault();
          e.stopPropagation();
          closeDetails();
        }
      }}
    >
      <header className="details-head">
        <div>
          <h2>{title}</h2>
          {node && <p className="details-label">{node.label || 'Untitled'}</p>}
        </div>
        <button
          className="icon-button"
          onClick={closeDetails}
          title="Close (Alt+Enter)"
          aria-label="Close notes and details"
        >
          <X size={16} aria-hidden />
        </button>
      </header>
      {!node ? (
        <div className="details-body">
          <p className="hint">Select one step to see or write its notes.</p>
          <NotesList sheet={sheet} forTeam={forTeam} />
        </div>
      ) : isContainer(node) ? (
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

/** Who gets to read a field: the same mark on every one that clients see. */
function ClientsSee() {
  return (
    <span className="who">
      <Eye size={12} aria-hidden /> Clients see this
    </span>
  );
}

/** What clients read about a step. */
function Notes({
  node,
  edit,
  rows,
  placeholder,
}: {
  node: FlowNodeData;
  edit: NodeEdit;
  rows: number;
  placeholder: string;
}) {
  return (
    <label>
      <span className="label-row">
        Notes <ClientsSee />
      </span>
      <textarea
        aria-label="Notes"
        aria-description="Clients see this"
        rows={rows}
        value={node.details}
        maxLength={LIMITS.details}
        placeholder={placeholder}
        onChange={(e) => edit('details', (n) => (n.details = e.target.value), true)}
      />
    </label>
  );
}

/** Set apart from what clients see, and kept off the screen while it is being shared. */
function InternalNotes({ node, edit }: { node: FlowNodeData; edit: NodeEdit }) {
  const sharing = useUi((s) => s.barsHidden);
  if (sharing)
    return node.internalNotes ? (
      <p className="hint">Internal notes are hidden until you show the menus again.</p>
    ) : null;
  return (
    <div className="team-only">
      <OptionalNote
        label="Internal notes"
        hint={
          <span className="who">
            <LockKeyhole size={12} aria-hidden /> Only your team
          </span>
        }
        field="internalNotes"
        rows={3}
        placeholder="Clients never get this"
        node={node}
        edit={edit}
      />
    </div>
  );
}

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
  hint: ReactNode;
  field: 'internalNotes' | 'openQuestion';
  rows: number;
  placeholder: string;
  node: FlowNodeData;
  edit: NodeEdit;
}) {
  return (
    <label>
      <span className="label-row">
        {label} {hint}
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
      <Notes node={node} edit={edit} rows={6} placeholder="Shown when someone clicks this step" />
      <OptionalNote
        label="Open question"
        hint={<ClientsSee />}
        field="openQuestion"
        rows={2}
        placeholder="What still needs an answer?"
        node={node}
        edit={edit}
      />
      <InternalNotes node={node} edit={edit} />
      {isHubspot && <HubspotFields node={node} edit={edit} />}
      <UrlField
        label="Web link"
        hint={<ClientsSee />}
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
      <Notes
        node={node}
        edit={edit}
        rows={4}
        placeholder={`Shown when someone clicks this ${lane ? 'lane' : 'group'}`}
      />
      <InternalNotes node={node} edit={edit} />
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
      <legend className="label-row">
        HubSpot <ClientsSee />
      </legend>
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
