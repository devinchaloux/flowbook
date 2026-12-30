import type { StepKind } from '../format';
import { supportsSaveInPlace } from '../files/fileAccess';
import { driveAccount, prepareDrive } from '../files/driveAuth';
import { driveAvailable } from '../files/driveConfig';
import {
  newWorkbook,
  openFromDrive,
  save,
  saveAs,
  saveToDrive,
  switchDriveAccount,
} from '../files/fileActions';
import { openAny } from '../import/importActions';
import { canvasHandle } from '../editor/canvasHandle';
import {
  addBranchOfSelection,
  addChildOfSelection,
  separateFlowLabel,
  startSeparateFlow,
  alignSelection,
  branchAction,
  canSelectWorkflow,
  collapseAll,
  copySelectionText,
  deleteSelection,
  directionNames,
  distributeSelection,
  duplicateSelection,
  expandAll,
  boxFlow,
  closeDetails,
  flowToBox,
  groupSelection,
  openDetails,
  openSheetList,
  pasteFromClipboard,
  selectAll,
  selectWorkflow,
  showDetails,
  startEditingEdge,
  startEditingNode,
  setAutoArrange,
  tidyUp,
  turnSheet,
  toggleBranches,
  toggleStepNumbers,
  ungroupSelection,
} from '../editor/commands';
import { insertStep } from '../editor/insertStep';
import { openFind } from '../editor/find';
import { toggleBars } from '../editor/hideBars';
import { copyPicture } from '../editor/copyPicture';
import { collapsibleSteps } from '../model/branches';
import { getActiveSheet, getCollapsed, useEditor } from '../store/editorStore';
import { showsMinimap, useUi } from '../store/uiStore';
import { modKey, replaceKeys } from '../shared/useCanvasZoom';
import { typeIcon, type IconName } from '../shared/iconPaths';
import { stepTypeGroups } from '../shared/stepTypes';
import { nodeTypeInfo } from '../shared/theme';
import { openExample } from '../templates/templateActions';

const TEAM_GUIDE = 'https://github.com/devinchaloux/flowbook/blob/main/docs/TEAM_GUIDE.md';

export interface MenuCommand {
  kind: 'command';
  label: string;
  /** The shortcut, as shown in the menu and the shortcuts list. */
  keys?: string;
  run: () => unknown;
  /** Gets something ready while the person is on the item, before they choose it. */
  prepare?: () => void;
  disabled?: boolean;
  /** For on/off settings: shown with a check mark. */
  checked?: boolean;
  /** One of a few choices, not a setting that is on or off. */
  oneOf?: boolean;
  /** A step type's icon. */
  icon?: IconName | null;
}
export interface MenuLink {
  kind: 'link';
  label: string;
  href: string;
}
export type MenuEntry =
  MenuCommand | MenuLink | { kind: 'separator' } | { kind: 'heading'; label: string };

export interface MenuDef {
  name: string;
  /** Built when the menu opens, so it reflects the selection and settings right then. */
  items: () => MenuEntry[];
}

const sep = { kind: 'separator' } as const;
const cmd = (
  label: string,
  run: () => unknown,
  options: Omit<MenuCommand, 'kind' | 'label' | 'run'> = {},
): MenuCommand => ({ kind: 'command', label, run, ...options });

const editor = () => useEditor.getState();
const ui = () => useUi.getState();

async function copyToClipboard(cut: boolean) {
  const text = copySelectionText();
  if (!text) return;
  try {
    await navigator.clipboard.writeText(text);
    if (cut) deleteSelection();
  } catch {
    ui().set({
      error: `The browser didn’t allow copying from the menu. Press ${modKey}+${cut ? 'X' : 'C'} instead.`,
    });
  }
}

/** The app bar's menus. Every command the editor has is here, with its shortcut. */
export function appMenus(openFallback: () => void): MenuDef[] {
  return [
    {
      name: 'File',
      items: () => {
        const { doc } = editor();
        const { busy, autosave } = ui();
        return [
          cmd('New workbook', newWorkbook, { disabled: busy }),
          cmd('New from a template…', () => ui().set({ templatesOpen: 'workbook' }), {
            disabled: busy,
          }),
          cmd('Open…', () => openAny(openFallback), {
            keys: `${modKey}+O`,
            disabled: busy,
          }),
          cmd('Import from Xmind…', () => openAny(openFallback), { disabled: busy }),
          ...(driveAvailable
            ? [
                cmd('Open from Google Drive…', openFromDrive, {
                  prepare: prepareDrive,
                  disabled: busy,
                }),
              ]
            : []),
          sep,
          cmd('Save', save, { keys: `${modKey}+S`, disabled: busy || !doc }),
          cmd('Save as…', saveAs, { keys: `${modKey}+Shift+S`, disabled: busy || !doc }),
          ...(driveAvailable
            ? [
                cmd('Save to Google Drive…', saveToDrive, {
                  prepare: prepareDrive,
                  disabled: busy || !doc,
                }),
              ]
            : []),
          ...(supportsSaveInPlace || driveAvailable
            ? [
                cmd('Autosave', () => ui().setAutosave(!autosave), {
                  checked: autosave,
                  disabled: !doc,
                }),
              ]
            : []),
          cmd('Earlier versions…', () => ui().set({ versionsOpen: true }), { disabled: !doc }),
          sep,
          cmd('Share with a client…', () => ui().set({ shareOpen: true }), { disabled: !doc }),
          cmd('Export…', () => ui().set({ exportOpen: true }), { disabled: !doc }),
          sep,
          cmd('Settings…', () => ui().set({ settingsOpen: 'workbook' }), { disabled: !doc }),
          ...(driveAvailable && driveAccount()
            ? [
                cmd('Switch Google account…', switchDriveAccount, {
                  prepare: prepareDrive,
                  disabled: busy,
                }),
              ]
            : []),
        ];
      },
    },
    {
      name: 'Edit',
      items: () => {
        const { doc, past, future, selection } = editor();
        const none = selection.nodes.length === 0 && selection.edges.length === 0;
        const nodes = selection.nodes.length;
        const one = nodes === 1 && selection.edges.length === 0;
        const oneEdge = selection.edges.length === 1 && nodes === 0;
        return [
          cmd('Undo', () => editor().undo(), { keys: `${modKey}+Z`, disabled: !past.length }),
          cmd('Redo', () => editor().redo(), {
            keys: `${modKey}+Shift+Z`,
            disabled: !future.length,
          }),
          sep,
          cmd('Cut', () => copyToClipboard(true), { keys: `${modKey}+X`, disabled: !nodes }),
          cmd('Copy', () => copyToClipboard(false), { keys: `${modKey}+C`, disabled: !nodes }),
          cmd(nodes ? 'Copy as picture' : 'Copy sheet as picture', copyPicture, {
            keys: `${modKey}+Shift+C`,
            disabled: !getActiveSheet()?.nodes.length,
          }),
          cmd('Paste', () => pasteFromClipboard(canvasHandle()?.center() ?? { x: 0, y: 0 }), {
            keys: `${modKey}+V`,
            disabled: !doc,
          }),
          cmd('Duplicate', duplicateSelection, { keys: `${modKey}+D`, disabled: !nodes }),
          cmd('Delete', deleteSelection, { keys: 'Delete', disabled: none }),
          sep,
          cmd('Select all', selectAll, { keys: `${modKey}+A`, disabled: !doc }),
          cmd('Select whole workflow', selectWorkflow, { disabled: !canSelectWorkflow() }),
          cmd('Find…', () => openFind(), { keys: `${modKey}+F`, disabled: !doc }),
          cmd('Find and replace…', () => openFind({ replace: true }), {
            keys: replaceKeys,
            disabled: !doc,
          }),
          sep,
          cmd(
            'Edit label',
            () =>
              one ? startEditingNode(selection.nodes[0]!) : startEditingEdge(selection.edges[0]!),
            { keys: 'F2', disabled: !one && !oneEdge },
          ),
          cmd('Change step type…', () => ui().set({ typeMenuOpen: true }), {
            keys: '/',
            disabled: !nodes,
          }),
          cmd('Notes and details', openDetails, { keys: 'Alt+Enter', disabled: !one }),
        ];
      },
    },
    {
      name: 'View',
      items: () => {
        const zoom = canvasHandle()?.zoom;
        const { minimap, editorLegend, quickKeys, detailsOpen } = ui();
        const sheet = getActiveSheet();
        const steps = sheet?.nodes.length ?? 0;
        const branch = branchAction();
        const collapsed = getCollapsed().size;
        const canCollapse = !!sheet && collapsibleSteps(sheet).size > collapsed;
        const mapShown = showsMinimap(minimap, steps);
        const selected = editor().selection.nodes;
        return [
          cmd('Zoom in', () => zoom?.zoomBy(1), { keys: `${modKey}+=`, disabled: !zoom }),
          cmd('Zoom out', () => zoom?.zoomBy(-1), { keys: `${modKey}+−`, disabled: !zoom }),
          cmd('Zoom to 100%', () => zoom?.zoomTo(1), { keys: `${modKey}+0`, disabled: !zoom }),
          cmd('Fit the whole sheet', () => zoom?.fitAll(), { keys: 'Shift+1', disabled: !zoom }),
          cmd('Fit the selection', () => zoom?.fitSteps(selected), {
            keys: 'Shift+2',
            disabled: !zoom || !selected.length,
          }),
          sep,
          cmd(branch === 'expand' ? 'Expand branch' : 'Collapse branch', () => toggleBranches(), {
            keys: `${modKey}+.`,
            disabled: !branch,
          }),
          cmd('Collapse all branches', collapseAll, { disabled: !canCollapse }),
          cmd('Expand all branches', expandAll, { disabled: !collapsed }),
          sep,
          cmd('Go to sheet…', openSheetList, {
            keys: `${modKey}+K`,
            disabled: (editor().doc?.file.sheets.length ?? 0) < 2,
          }),
          cmd('Workbook summary…', () => ui().set({ summaryOpen: true }), {
            disabled: !editor().doc,
          }),
          sep,
          cmd('Show notes and details', detailsOpen ? closeDetails : showDetails, {
            checked: detailsOpen,
            disabled: !zoom,
          }),
          cmd('Show overview map', () => ui().setView({ minimap: mapShown ? 'off' : 'on' }), {
            checked: mapShown,
            disabled: !zoom,
          }),
          cmd('Show step numbers (clients see them too)', toggleStepNumbers, {
            checked: !!sheet?.numbered,
            disabled: !steps,
          }),
          cmd('Preview color legend', () => ui().setView({ editorLegend: !editorLegend }), {
            checked: editorLegend,
            disabled: !zoom,
          }),
          cmd('Show quick keys', () => ui().setView({ quickKeys: !quickKeys }), {
            checked: quickKeys,
            disabled: !zoom,
          }),
          sep,
          cmd('Hide menus while sharing your screen', toggleBars, {
            keys: `${modKey}+\\`,
            disabled: !editor().doc,
          }),
        ];
      },
    },
    {
      name: 'Insert',
      items: () => {
        const noDoc = !editor().doc;
        const { nodes, edges } = editor().selection;
        const one = nodes.length === 1;
        const onConnector = nodes.length === 0 && edges.length === 1;
        const type = (t: StepKind) =>
          cmd(nodeTypeInfo[t].label, () => insertStep(t), { disabled: noDoc, icon: typeIcon(t) });
        return [
          ...(one
            ? [
                cmd('Next step', () => addChildOfSelection(), { keys: 'Enter' }),
                cmd('Branch from this step', addBranchOfSelection, { keys: 'Tab' }),
                sep,
              ]
            : []),
          {
            kind: 'heading',
            label: one
              ? 'After the selected step'
              : onConnector
                ? 'On the selected connector'
                : 'In the middle of the view',
          },
          ...stepTypeGroups(getActiveSheet()?.kind).flatMap((group, i) => [
            ...(i > 0 ? [{ kind: 'heading', label: group.name } as const] : []),
            ...group.types.map((t) => type(t)),
          ]),
          sep,
          cmd(separateFlowLabel(getActiveSheet()?.kind), startSeparateFlow, {
            disabled: !getActiveSheet()?.nodes.length,
          }),
          cmd('Steps from a list…', () => ui().set({ outlineOpen: true }), { disabled: noDoc }),
          cmd('Sheet from a template…', () => ui().set({ templatesOpen: 'sheet' }), {
            disabled: noDoc,
          }),
        ];
      },
    },
    {
      name: 'Arrange',
      items: () => {
        const sheet = getActiveSheet();
        const { nodes, edges } = editor().selection;
        const n = nodes.length;
        const canBox = !!sheet && n === 1 && !edges.length && !!flowToBox(sheet, nodes[0]!);
        const freeform = sheet?.layoutMode === 'freeform';
        const align = (label: string, mode: Parameters<typeof alignSelection>[0]) =>
          cmd(label, () => alignSelection(mode), { disabled: n < 2 });
        return [
          cmd('Group', () => groupSelection(), { keys: `${modKey}+G`, disabled: !n }),
          cmd('Box the whole flow', boxFlow, { disabled: !canBox }),
          cmd('Put in a swimlane', () => groupSelection('lane'), { disabled: !n }),
          cmd('Ungroup', ungroupSelection, { keys: `${modKey}+Shift+G`, disabled: !n }),
          sep,
          cmd('Auto-arrange', () => setAutoArrange(freeform), {
            checked: !!sheet && !freeform,
            disabled: !sheet,
          }),
          cmd('Tidy up the whole sheet', tidyUp, { disabled: !sheet }),
          { kind: 'heading', label: 'Direction' },
          ...(['down', 'right'] as const).map((way) =>
            cmd(directionNames[way], () => turnSheet(way), {
              checked: sheet?.layoutDirection === way,
              oneOf: true,
              disabled: !sheet,
            }),
          ),
          // Tidy sheets place steps themselves.
          ...(freeform
            ? [
                { kind: 'heading', label: 'Align' } as const,
                align('Align left', 'left'),
                align('Align centers', 'center'),
                align('Align right', 'right'),
                align('Align tops', 'top'),
                align('Align middles', 'middle'),
                align('Align bottoms', 'bottom'),
                cmd('Space evenly across', () => distributeSelection('horizontal'), {
                  disabled: n < 3,
                }),
                cmd('Space evenly down', () => distributeSelection('vertical'), {
                  disabled: n < 3,
                }),
              ]
            : []),
        ];
      },
    },
    {
      name: 'Help',
      items: () => [
        cmd('Example workbook', openExample, { disabled: ui().busy }),
        cmd('Keyboard shortcuts', () => ui().set({ shortcutsOpen: true }), { keys: '?' }),
        { kind: 'link', label: 'Team guide', href: TEAM_GUIDE },
        sep,
        cmd('Diagnostics…', () => ui().set({ diagnosticsOpen: true })),
        {
          kind: 'link',
          label: 'Third-party notices',
          href: `${import.meta.env.BASE_URL}third-party-notices.txt`,
        },
      ],
    },
  ];
}
