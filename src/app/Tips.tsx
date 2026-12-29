import { useEffect, useLayoutEffect, useRef, useState } from 'react';

/** The bars whose buttons say what they do as soon as they are pointed at. */
const BARS =
  '.topbar, .step-bar, .sheet-header, .selection-toolbar, .zoom-control, .sheet-tabs, .quick-keys';
/** Long enough that passing over a button shows nothing. The browser's own takes a second or more. */
const WAIT_MS = 250;
const GAP = 8;

/**
 * Shows a button's title in the bars at once and in a readable size, where the browser would
 * show a small one late. The title is put aside while the tip is up, so both never show.
 */
export function Tips() {
  const [tip, setTip] = useState<{ text: string; on: DOMRect; side: boolean } | null>(null);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let on: { el: HTMLElement; text: string } | null = null;
    const hide = () => {
      clearTimeout(timer);
      if (on && !on.el.hasAttribute('title')) on.el.setAttribute('title', on.text);
      on = null;
      setTip(null);
    };
    const show = (e: Event) => {
      const target = e.target as HTMLElement;
      if (on?.el.contains(target)) return;
      hide();
      const el = target.closest?.<HTMLElement>('[title]');
      const bar = el?.closest<HTMLElement>(BARS);
      if (!el || !bar || (e.type === 'focusin' && !el.matches(':focus-visible'))) return;
      const text = el.title;
      if (!text) return;
      timer = setTimeout(() => {
        if (!el.isConnected || el.getAttribute('aria-expanded') === 'true') return;
        on = { el, text };
        el.removeAttribute('title');
        setTip({ text, on: el.getBoundingClientRect(), side: bar.matches('.step-bar') });
      }, WAIT_MS);
    };
    document.addEventListener('pointerover', show);
    document.addEventListener('focusin', show);
    for (const end of ['pointerdown', 'keydown', 'wheel', 'dragstart'])
      document.addEventListener(end, hide, true);
    document.documentElement.addEventListener('pointerleave', hide);
    return () => {
      hide();
      document.removeEventListener('pointerover', show);
      document.removeEventListener('focusin', show);
      for (const end of ['pointerdown', 'keydown', 'wheel', 'dragstart'])
        document.removeEventListener(end, hide, true);
      document.documentElement.removeEventListener('pointerleave', hide);
    };
  }, []);

  useLayoutEffect(() => {
    const el = box.current;
    if (!el || !tip) return;
    const { on, side } = tip;
    const { offsetWidth: width, offsetHeight: height } = el;
    const below = on.bottom + GAP + height < window.innerHeight;
    const x = side ? on.right + GAP : on.left + on.width / 2 - width / 2;
    const y = side
      ? on.top + on.height / 2 - height / 2
      : below
        ? on.bottom + GAP
        : on.top - GAP - height;
    el.style.left = `${Math.max(4, Math.min(x, window.innerWidth - width - 4))}px`;
    el.style.top = `${Math.max(4, y)}px`;
  }, [tip]);

  // The buttons carry their own names, so this is for the eye only.
  return (
    tip && (
      <div ref={box} className="tip" aria-hidden>
        {tip.text}
      </div>
    )
  );
}
