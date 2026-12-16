import { useMemo, useState } from 'react';
import type { FlowNodeData } from '../format';
import { actionPatterns, actionTypes, type ActionType } from '../shared/hubspot';
import { chooseAction } from './commands';
import { ToolMenu } from './ToolMenu';

/**
 * What a HubSpot action does, picked from a searchable list. Picking one for an unlabeled
 * step fills in its pattern, e.g. "Set property: ___ = ___", ready to type into.
 */
export function ActionPicker({ node }: { node: FlowNodeData }) {
  const current = node.hubspot?.actionType;
  return (
    <ToolMenu
      name="HubSpot action"
      title={current ? `Action: ${current}` : 'Choose the HubSpot action'}
      label={current ?? 'Choose action'}
      className={current ? undefined : 'prompt'}
    >
      {(close) => (
        <ActionList current={current} onPick={(a) => (close(), chooseAction(node.id, a))} />
      )}
    </ToolMenu>
  );
}

function ActionList({
  current,
  onPick,
}: {
  current: string | undefined;
  onPick: (action: ActionType) => void;
}) {
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);
  const options = useMemo(() => {
    const q = query.trim().toLowerCase();
    return actionTypes.filter((a) => !q || a.toLowerCase().includes(q));
  }, [query]);

  return (
    <div className="action-list">
      <input
        value={query}
        placeholder="Search actions"
        aria-label="Search actions"
        role="combobox"
        aria-expanded
        aria-controls="action-options"
        aria-activedescendant={options[index] ? `action-${index}` : undefined}
        onChange={(e) => {
          setQuery(e.target.value);
          setIndex(0);
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            e.stopPropagation();
            const step = e.key === 'ArrowDown' ? 1 : -1;
            setIndex((i) => Math.max(0, Math.min(options.length - 1, i + step)));
          } else if (e.key === 'Enter') {
            e.preventDefault();
            e.stopPropagation();
            const pick = options[index];
            if (pick) onPick(pick);
          }
        }}
      />
      <ul id="action-options" role="listbox" aria-label="HubSpot actions">
        {options.map((a, i) => (
          <li
            key={a}
            id={`action-${i}`}
            role="option"
            aria-selected={i === index}
            className={`${i === index ? 'active' : ''}${a === current ? ' current' : ''}`}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => onPick(a)}
          >
            <span>{a}</span>
            <span className="pattern">{actionPatterns[a].label}</span>
          </li>
        ))}
        {options.length === 0 && <li className="muted">No matching action</li>}
      </ul>
    </div>
  );
}
