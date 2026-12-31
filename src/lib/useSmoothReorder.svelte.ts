interface DragSnapshot {
  fromIndex: number;
  toIndex: number;
  startClientY: number;
  startScrollTop: number;
  dy: number;
  rects: Array<{ top: number; height: number; center: number }>;
  pitch: number;
}

export interface ReorderStyleOptions {
  backgroundColor?: string;
  color?: string;
  fontWeight?: number | string;
}

/**
 * Silky-smooth 60fps vertical pointer drag-to-reorder helper for Svelte 5 runes.
 * Zero HTML5 drag ghost, GPU-accelerated translate3d spring easing,
 * container auto-scroll compensated, and zero-flicker frame commit.
 */
export function useSmoothReorder(
  count: () => number,
  onReorder: (fromIndex: number, toIndex: number) => void,
  gapPx = 6
) {
  let containerEl = $state<HTMLDivElement | null>(null);
  const itemEls: Array<HTMLElement | null> = [];

  let dragState = $state<{
    fromIndex: number;
    toIndex: number;
    dy: number;
    pitch: number;
  } | null>(null);

  let dragSnap: DragSnapshot | null = null;
  let rafId: number | null = null;
  let lastClientY = 0;
  let autoScrollTimer: number | null = null;

  function cleanup() {
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    if (autoScrollTimer !== null) {
      window.clearInterval(autoScrollTimer);
      autoScrollTimer = null;
    }
    document.body.style.userSelect = "";
    document.body.style.cursor = "";
  }

  function recalcPosition(clientY: number) {
    const snap = dragSnap;
    if (!snap) return;
    const container = containerEl;
    const scrollDelta = container
      ? container.scrollTop - snap.startScrollTop
      : 0;
    const rawDy = clientY - snap.startClientY + scrollDelta;

    const minDy = -snap.fromIndex * snap.pitch;
    const maxDy = (snap.rects.length - 1 - snap.fromIndex) * snap.pitch;
    const dy = Math.max(minDy - 8, Math.min(maxDy + 8, rawDy));

    const draggedCenter = snap.rects[snap.fromIndex].center + dy;
    let toIndex = snap.fromIndex;
    for (let i = 0; i < snap.rects.length; i += 1) {
      const targetCenter = snap.rects[i].center;
      if (i < snap.fromIndex && draggedCenter < targetCenter) {
        toIndex = i;
        break;
      }
      if (i > snap.fromIndex && draggedCenter > targetCenter) {
        toIndex = i;
      }
    }

    snap.dy = dy;
    snap.toIndex = toIndex;
    dragState = {
      fromIndex: snap.fromIndex,
      toIndex,
      dy,
      pitch: snap.pitch,
    };
  }

  function startDrag(index: number, e: PointerEvent) {
    if (e.button !== 0 || count() < 2) return;
    e.preventDefault();
    e.stopPropagation();

    const rects: Array<{ top: number; height: number; center: number }> = [];
    for (let i = 0; i < count(); i += 1) {
      const el = itemEls[i];
      if (!el) return;
      const r = el.getBoundingClientRect();
      rects.push({
        top: r.top,
        height: r.height,
        center: r.top + r.height / 2,
      });
    }
    if (rects.length === 0) return;

    const pitch =
      rects.length >= 2 ? rects[1].top - rects[0].top : rects[0].height + gapPx;

    const container = containerEl;
    dragSnap = {
      fromIndex: index,
      toIndex: index,
      startClientY: e.clientY,
      startScrollTop: container ? container.scrollTop : 0,
      dy: 0,
      rects,
      pitch,
    };
    lastClientY = e.clientY;
    document.body.style.userSelect = "none";
    document.body.style.cursor = "grabbing";

    dragState = { fromIndex: index, toIndex: index, dy: 0, pitch };

    const onMove = (ev: PointerEvent) => {
      lastClientY = ev.clientY;
      if (rafId !== null) return;
      rafId = requestAnimationFrame(() => {
        rafId = null;
        recalcPosition(lastClientY);
      });
    };

    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      const snap = dragSnap;
      dragSnap = null;
      cleanup();
      dragState = null;
      if (snap && snap.fromIndex !== snap.toIndex) {
        onReorder(snap.fromIndex, snap.toIndex);
      }
    };

    window.addEventListener("pointermove", onMove, { passive: true });
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);

    if (container && container.scrollHeight > container.clientHeight + 4) {
      autoScrollTimer = window.setInterval(() => {
        if (!dragSnap || !containerEl) return;
        const cRect = containerEl.getBoundingClientRect();
        const y = lastClientY;
        const edge = 38;
        let speed = 0;
        if (y < cRect.top + edge) {
          speed = -Math.ceil(((cRect.top + edge - y) / edge) * 9);
        } else if (y > cRect.bottom - edge) {
          speed = Math.ceil(((y - (cRect.bottom - edge)) / edge) * 9);
        }
        if (speed !== 0) {
          containerEl.scrollTop += speed;
          recalcPosition(y);
        }
      }, 16);
    }
  }

  function setItemRef(index: number) {
    return (el: HTMLElement | null) => {
      itemEls[index] = el;
    };
  }

  function itemRef(index: number) {
    return (node: HTMLElement) => {
      itemEls[index] = node;
      return () => {
        if (itemEls[index] === node) itemEls[index] = null;
      };
    };
  }

  function getItemStyle(index: number, base: ReorderStyleOptions = {}): string {
    const baseCss = [
      base.backgroundColor ? `background-color: ${base.backgroundColor}` : "",
      base.color ? `color: ${base.color}` : "",
      base.fontWeight !== undefined ? `font-weight: ${base.fontWeight}` : "",
    ]
      .filter(Boolean)
      .join("; ");

    const withBase = (extra: string) =>
      baseCss ? `${baseCss}; ${extra}` : extra;

    if (!dragState) {
      return withBase("transform: translate3d(0, 0, 0); transition: none;");
    }
    const { fromIndex, toIndex, dy, pitch } = dragState;
    if (index === fromIndex) {
      return withBase(
        `transform: translate3d(0, ${dy}px, 0) scale(1.016); z-index: 30; position: relative; box-shadow: 0 10px 26px rgba(0, 0, 0, 0.22); border-color: var(--accent); transition: box-shadow 150ms ease, border-color 150ms ease;`
      );
    }

    let shift = 0;
    if (fromIndex < toIndex && index > fromIndex && index <= toIndex) {
      shift = -pitch;
    } else if (fromIndex > toIndex && index >= toIndex && index < fromIndex) {
      shift = pitch;
    }
    return withBase(
      `transform: translate3d(0, ${shift}px, 0); position: relative; z-index: 1; transition: transform 190ms cubic-bezier(0.22, 1, 0.36, 1);`
    );
  }

  return {
    get containerEl() {
      return containerEl;
    },
    set containerEl(el: HTMLDivElement | null) {
      containerEl = el;
    },
    setItemRef,
    itemRef,
    startDrag,
    getItemStyle,
    get isDragging() {
      return dragState !== null;
    },
    get draggingIndex() {
      return dragState?.fromIndex ?? -1;
    },
  };
}

export function reorderArray<T>(
  list: T[],
  fromIndex: number,
  toIndex: number
): T[] {
  if (
    fromIndex === toIndex ||
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= list.length ||
    toIndex >= list.length
  ) {
    return list;
  }
  const next = list.slice();
  const [moved] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, moved);
  return next;
}
