/**
 * The button on a step that hides what comes after it, or shows it again. Collapsed, it says
 * how many steps are hidden ("+7"). Shared by the editor and the client viewer.
 */
export function BranchToggle({
  label,
  hidden,
  collapsed,
  className = '',
  title = collapsed ? 'Show what comes next' : 'Hide what comes next',
  onToggle,
}: {
  /** The step's label, for screen readers. */
  label: string;
  hidden: number;
  collapsed: boolean;
  className?: string;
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
      onClick={(e) => {
        e.stopPropagation();
        onToggle();
      }}
      onDoubleClick={(e) => e.stopPropagation()}
    >
      {collapsed ? `+${hidden}` : '−'}
    </button>
  );
}
