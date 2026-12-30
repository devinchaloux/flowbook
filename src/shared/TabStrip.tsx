import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useEffect, useRef, useState, type ComponentProps } from 'react';

/** Room kept beside the tab in view, so the next one shows that there is more. */
const PEEK = 48;

/**
 * One row of sheet tabs, however many there are. With more than fit, the row scrolls, with an
 * arrow at each end. The tab marked "active" is kept in sight.
 */
export function TabStrip({
  activeKey,
  className = '',
  children,
  ...rest
}: ComponentProps<'div'> & {
  /** Changes when another tab is the active one, or when it moves. */
  activeKey: string;
}) {
  const strip = useRef<HTMLDivElement>(null);
  // Which way there are more tabs. Null: they all fit.
  const [more, setMore] = useState<{ left: boolean; right: boolean } | null>(null);
  const overflows = more !== null;

  const measure = () => {
    const el = strip.current;
    if (!el) return;
    const room = el.scrollWidth - el.clientWidth;
    const left = el.scrollLeft > 1;
    const right = el.scrollLeft < room - 1;
    setMore((was) => {
      if (room <= 1) return null;
      return was?.left === left && was.right === right ? was : { left, right };
    });
  };

  // After every change to the tabs, and when the window or a tab's width changes.
  useEffect(measure);
  useEffect(() => {
    const watch = new ResizeObserver(measure);
    watch.observe(strip.current!);
    return () => watch.disconnect();
  }, []);

  // Again once the arrows are there, as they take some of the room.
  useEffect(() => {
    const el = strip.current;
    const tab = el?.querySelector('.active');
    if (!el || !tab) return;
    const row = el.getBoundingClientRect();
    const at = tab.getBoundingClientRect();
    // Less room beside it on a phone, where a long name can take most of the row.
    const peek = Math.max(0, Math.min(PEEK, (row.width - at.width) / 2));
    if (at.left < row.left + peek) el.scrollLeft += at.left - row.left - peek;
    else if (at.right > row.right - peek) el.scrollLeft += at.right - row.right + peek;
  }, [activeKey, overflows]);

  const page = (way: 1 | -1) => {
    const el = strip.current!;
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    el.scrollBy({
      left: way * Math.max(el.clientWidth - 2 * PEEK, PEEK),
      behavior: calm ? 'auto' : 'smooth',
    });
  };
  // For the mouse only: the keyboard goes from tab to tab, and the row follows.
  const arrow = (way: 1 | -1) => {
    const Icon = way < 0 ? ChevronLeft : ChevronRight;
    return (
      <button
        className="tab-scroll"
        tabIndex={-1}
        aria-hidden
        title={way < 0 ? 'Show earlier sheets' : 'Show later sheets'}
        disabled={!(way < 0 ? more?.left : more?.right)}
        onClick={() => page(way)}
      >
        <Icon size={16} />
      </button>
    );
  };

  return (
    <>
      {overflows && arrow(-1)}
      <div
        {...rest}
        ref={strip}
        className={`tab-strip ${className}${more?.left ? ' more-left' : ''}${more?.right ? ' more-right' : ''}`}
        onScroll={measure}
        onWheel={(e) => {
          // A plain mouse wheel only turns up and down.
          if (e.ctrlKey || Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
          e.currentTarget.scrollLeft += e.deltaY * (e.deltaMode === 1 ? 16 : 1);
        }}
      >
        {children}
      </div>
      {overflows && arrow(1)}
    </>
  );
}
