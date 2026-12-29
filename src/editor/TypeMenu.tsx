import { useEffect, useMemo, useRef, useState } from 'react';
import { stepKind, type StepKind } from '../format';
import { typeIcon } from '../shared/iconPaths';
import { Icon } from '../shared/icons';
import { stepTypeGroups } from '../shared/stepTypes';
import { useActiveSheet, useEditor } from '../store/editorStore';
import { useUi } from '../store/uiStore';
import { setTypeOfSelection } from './commands';
import { nodeTypeInfo } from '../shared/theme';

/** "/" menu: type to filter, arrows to move, Enter to change the selected steps' type. */
export function TypeMenu() {
  const [query, setQuery] = useState('');
  const sheet = useActiveSheet();
  const kind = sheet?.kind;
  // Starts on the type the step has, so Enter alone changes nothing.
  const [index, setIndex] = useState(() => {
    const id = useEditor.getState().selection.nodes[0];
    const step = sheet?.nodes.find((n) => n.id === id);
    const type = step && stepKind(step);
    return Math.max(
      0,
      type
        ? stepTypeGroups(kind)
            .flatMap((g) => g.types)
            .indexOf(type)
        : 0,
    );
  });
  const input = useRef<HTMLInputElement>(null);
  const close = () => useUi.getState().set({ typeMenuOpen: false });

  const options = useMemo(() => {
    const q = query.trim().toLowerCase();
    const types = stepTypeGroups(kind).flatMap((group) => group.types);
    return types.filter((t) => {
      const info = nodeTypeInfo[t];
      return !q || [info.label, info.group, info.also].some((s) => s?.toLowerCase().includes(q));
    });
  }, [query, kind]);

  useEffect(() => input.current?.focus(), []);

  function choose(type: StepKind | undefined) {
    if (type) setTypeOfSelection(type);
    close();
  }

  return (
    <div className="type-menu" role="dialog" aria-label="Change type">
      <input
        ref={input}
        value={query}
        placeholder="Change type to…"
        aria-label="Filter types"
        onChange={(e) => {
          setQuery(e.target.value);
          setIndex(0);
        }}
        onBlur={close}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            setIndex((i) => Math.min(i + 1, options.length - 1));
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setIndex((i) => Math.max(i - 1, 0));
          } else if (e.key === 'Enter') {
            e.preventDefault();
            choose(options[index]);
          } else if (e.key === 'Escape') {
            e.preventDefault();
            close();
          }
        }}
      />
      <ul role="listbox">
        {options.map((t, i) => (
          <li
            key={t}
            role="option"
            aria-selected={i === index}
            className={i === index ? 'active' : ''}
            onMouseDown={(e) => {
              e.preventDefault();
              choose(t);
            }}
          >
            <Icon name={typeIcon(t)!} />
            <span>{nodeTypeInfo[t].label}</span>
            <span className="group">{nodeTypeInfo[t].group}</span>
          </li>
        ))}
        {options.length === 0 && <li className="muted">No matching type</li>}
      </ul>
    </div>
  );
}
