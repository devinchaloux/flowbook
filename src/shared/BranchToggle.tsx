import { ChevronDown, ChevronUp } from 'lucide-react';

/**
 * The button on a step that hides what comes after it, or shows it again. Collapsed, it says
 * how many steps are hidden ("7 more"). A chevron, never "+" or "−": "+" adds steps. Shared by the editor and the client viewer.
 */
export function BranchToggle({
  label,
  hidden,
  collapsed,
  className = '',
  tip,
  title = tip ? undefined : collapsed ? 'Show what comes next' : 'Hide what comes next',
  onToggle,
}: {
  /** The step's label, for screen readers. */
  label: string;
  hidden: number;
  collapsed: boolean;
  className?: string;
  /** Shown at once when pointed at, as on the "+" buttons, instead of the title. */
  tip?: string;
  title?: string;
  onToggle: () => void;
}) {
  return (
    <button
      className={`branch-toggle nodrag ${className}${collapsed ? ' closed' : ''}`}
      aria-expanded={!collapsed}
      aria-label={
        collapsed
          ? `Show ${hidden} more step${hidden === 1 ? '' : 's'} under ${label}`
          : `Hide the steps under ${label}`
      }
      title={title}
      data-tip={tip}
      onClick={(e) => {
        e.stopPropagation();
        onToggle();
      }}
      onDoubleClick={(e) => e.stopPropagation()}
    >
      {collapsed ? (
        <>
          {hidden} more
          <ChevronDown size={13} strokeWidth={2.5} aria-hidden />
        </>
      ) : (
        <ChevronUp size={14} strokeWidth={2.5} aria-hidden />
      )}
    </button>
  );
}
