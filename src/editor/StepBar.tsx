import { Ellipsis, Hand, ListPlus, SquareDashedMousePointer, Workflow } from 'lucide-react';
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
} from 'react';
import { kindFields, type SheetData, type StepKind } from '../format';
import { typeIcon } from '../shared/iconPaths';
import { Icon } from '../shared/icons';
import { stepTypeGroups, type StepTypeGroup } from '../shared/stepTypes';
import { defaultColor, nodeTypeInfo } from '../shared/theme';
import { useActiveSheet } from '../store/editorStore';
import { useUi } from '../store/uiStore';
import { byPointer, focusCanvas } from './canvasHandle';
import { commitEditing, separateFlowLabel, startSeparateFlow } from './commands';
import { STEP_DRAG, blankBeingNamed, insertStep, retypeBlank } from './insertStep';

const ICON = 18;
const TOOLS = ':scope > button, :scope > [role="group"] > button';

/**
 * Down the left of the canvas, always in sight: what dragging on empty canvas does, the step
 * types that fit the sheet (click to add one, or drag it into place), and other ways to add.
 */
export function StepBar() {
  const sheet = useActiveSheet();
  const selects = useUi((s) => s.dragSelects);
  const [more, setMore] = useState(false);
  const bar = useRef<HTMLDivElement>(null);
  const moreButton = useRef<HTMLButtonElement>(null);
  if (!sheet) return null;
  const { setView } = useUi.getState();
  const [main, ...rest] = stepTypeGroups(sheet.kind);
  // After a click with the mouse, the building keys go on working.
  const done = (e: MouseEvent) => {
    if (byPointer(e)) focusCanvas();
  };
  const closeMore = () => {
    setMore(false);
    moreButton.current?.focus();
  };

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if ((e.target as HTMLElement).closest('[role="menu"]')) return;
    const tools = [...e.currentTarget.querySelectorAll<HTMLElement>(TOOLS)].filter(
      (t) => !(t as HTMLButtonElement).disabled,
    );
    const at = tools.indexOf(e.target as HTMLElement);
    const step = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
    if (step && at >= 0) tools[(at + step + tools.length) % tools.length]!.focus();
    else if (e.key === 'ArrowRight' && e.target === moreButton.current) setMore(true);
    else if (e.key === 'Escape') focusCanvas();
    else return;
    e.preventDefault();
    e.stopPropagation();
  }

  return (
    <div
      ref={bar}
      className="step-bar"
      role="toolbar"
      aria-label="Add steps"
      aria-orientation="vertical"
      onPointerDownCapture={() => void (blank = blankBeingNamed())}
      onKeyDown={onKeyDown}
    >
      <div role="group" aria-label="Dragging on empty canvas">
        <button
          aria-pressed={!selects}
          onClick={(e) => {
            setView({ dragSelects: false });
            done(e);
          }}
          title="Drag on empty canvas to move around (Shift+drag selects an area)"
        >
          <Hand size={ICON} aria-hidden />
          <span>Move around</span>
        </button>
        <button
          tabIndex={-1}
          aria-pressed={selects}
          onClick={(e) => {
            setView({ dragSelects: true });
            done(e);
          }}
          title="Drag on empty canvas to select an area (Space+drag moves around)"
        >
          <SquareDashedMousePointer size={ICON} aria-hidden />
          <span>Select</span>
        </button>
      </div>
      <div role="group" aria-label="Step types">
        {main!.types.map((type) => (
          <StepButton key={type} type={type} />
        ))}
        <button
          ref={moreButton}
          tabIndex={-1}
          aria-haspopup="menu"
          aria-expanded={more}
          aria-label="More step types"
          title="More step types"
          onClick={() => setMore(!more)}
        >
          <Ellipsis size={ICON} aria-hidden />
          <span>More</span>
        </button>
      </div>
      <div role="group" aria-label="Other ways to add">
        <SeparateFlow sheet={sheet} />
        <button
          tabIndex={-1}
          aria-label="Steps from a list"
          title="Type or paste a list, and Flowbook draws the steps"
          onClick={() => useUi.getState().set({ outlineOpen: true })}
        >
          <ListPlus size={ICON} aria-hidden />
          <span>From a list</span>
        </button>
      </div>
      {more && <MoreTypes groups={rest} anchor={moreButton} close={closeMore} dismiss={setMore} />}
    </div>
  );
}

function SeparateFlow({ sheet }: { sheet: SheetData }) {
  return (
    <button
      tabIndex={-1}
      disabled={sheet.nodes.length === 0}
      // While a step is being named, that goes on until the click lands: a flow that was just
      // started isn't started twice.
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => startSeparateFlow()}
      title="Start another flow on this sheet, not connected to the others"
    >
      <Workflow size={ICON} aria-hidden />
      <span>{separateFlowLabel(sheet.kind)}</span>
    </button>
  );
}

const describe = (type: StepKind) =>
  `${nodeTypeInfo[type].label}: click to add it after the selected step, or drag it into place`;

/** A step type is dragged as its name; the canvas puts the step where it is let go. */
const draggable = (type: StepKind) => ({
  draggable: true,
  onDragStart: (e: React.DragEvent) => {
    e.dataTransfer.setData(STEP_DRAG, type);
    e.dataTransfer.effectAllowed = 'copy';
  },
});

/** The blank step that was being named when the bar was pressed: pressing it ends the naming. */
let blank: string | null = null;

function add(type: StepKind) {
  if (blank) {
    retypeBlank(blank, type);
    return;
  }
  commitEditing();
  insertStep(type);
}

function StepButton({ type }: { type: StepKind }) {
  const { label, tag } = nodeTypeInfo[type];
  return (
    <button
      tabIndex={-1}
      className={`color-${defaultColor(kindFields(type).type)}`}
      aria-label={`Add ${label}`}
      title={describe(type)}
      onClick={() => add(type)}
      {...draggable(type)}
    >
      <Icon name={typeIcon(type)!} />
      <span>{tag ?? label}</span>
    </button>
  );
}

/** The step types that aren't on the bar, beside it. */
function MoreTypes({
  groups,
  anchor,
  close,
  dismiss,
}: {
  groups: StepTypeGroup[];
  anchor: React.RefObject<HTMLButtonElement | null>;
  close: () => void;
  dismiss: (open: false) => void;
}) {
  const menu = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const el = menu.current;
    const button = anchor.current?.getBoundingClientRect();
    if (!el || !button) return;
    const top = Math.min(button.top, window.innerHeight - el.offsetHeight - 8);
    el.style.left = `${button.right + 8}px`;
    el.style.top = `${Math.max(8, top)}px`;
    el.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
  }, [anchor]);

  useEffect(() => {
    const outside = (e: Event) => {
      const target = e.target as Node;
      if (!menu.current?.contains(target) && !anchor.current?.contains(target)) dismiss(false);
    };
    const resized = () => dismiss(false);
    document.addEventListener('pointerdown', outside, true);
    window.addEventListener('resize', resized);
    return () => {
      document.removeEventListener('pointerdown', outside, true);
      window.removeEventListener('resize', resized);
    };
  }, [anchor, dismiss]);

  return (
    <div
      ref={menu}
      className="context-menu step-types"
      role="menu"
      aria-label="More step types"
      onKeyDown={(e) => {
        const items = [...e.currentTarget.querySelectorAll<HTMLElement>('[role="menuitem"]')];
        const at = items.indexOf(document.activeElement as HTMLElement);
        const move = (to: number) => items[(to + items.length) % items.length]?.focus();
        if (e.key === 'ArrowDown') move(at + 1);
        else if (e.key === 'ArrowUp') move(at - 1);
        else if (e.key === 'Home') move(0);
        else if (e.key === 'End') move(-1);
        else if (['Escape', 'Tab', 'ArrowLeft'].includes(e.key)) close();
        else return;
        e.preventDefault();
        e.stopPropagation();
      }}
      onDragEnd={() => dismiss(false)}
    >
      {groups.map((group) => (
        <div key={group.name} role="group" aria-label={group.name} data-group={group.name}>
          <div className="menu-heading" aria-hidden>
            {group.name}
          </div>
          {group.types.map((type) => (
            <button
              key={type}
              role="menuitem"
              tabIndex={-1}
              title={describe(type)}
              onClick={() => {
                dismiss(false);
                add(type);
              }}
              {...draggable(type)}
            >
              <Icon name={typeIcon(type)!} />
              <span>{nodeTypeInfo[type].label}</span>
            </button>
          ))}
        </div>
      ))}
    </div>
  );
}
