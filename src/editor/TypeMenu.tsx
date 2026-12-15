import { useEffect, useMemo, useRef, useState } from 'react';
import { NodeType } from '../format';
import { useUi } from '../store/uiStore';
import { setTypeOfSelection } from './commands';
import { nodeTypeInfo } from '../shared/theme';

/** "/" menu: type to filter, arrows to move, Enter to change the selected steps' type. */
export function TypeMenu() {
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const close = () => useUi.getState().set({ typeMenuOpen: false });

  const options = useMemo(() => {
    const q = query.trim().toLowerCase();
    return NodeType.options.filter((t) => {
      const info = nodeTypeInfo[t];
      return !q || info.label.toLowerCase().includes(q) || info.group.toLowerCase().includes(q);
    });
  }, [query]);

  useEffect(() => input.current?.focus(), []);

  function choose(type: NodeType | undefined) {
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
            <span className="group">{nodeTypeInfo[t].group}</span> {nodeTypeInfo[t].label}
          </li>
        ))}
        {options.length === 0 && <li className="muted">No matching type</li>}
      </ul>
    </div>
  );
}
