import {
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react';
import { Maximize2, Minimize2, RotateCcw, ZoomIn, ZoomOut } from 'lucide-react';
import { clampZoom, computeWheelZoomTransform } from '../utils/graphLayout';

interface ZoomPanViewportProps {
  children: (state: { zoom: number; panX: number; panY: number }) => ReactNode;
  toolbarLeft?: ReactNode;
  toolbarRight?: ReactNode;
  minZoom?: number;
  maxZoom?: number;
  initialZoom?: number;
  heightClassName?: string;
  title?: string;
  testId?: string;
}

export function ZoomPanViewport({
  children,
  toolbarLeft,
  toolbarRight,
  minZoom = 0.4,
  maxZoom = 2.4,
  initialZoom = 1,
  heightClassName = 'h-[540px]',
  title = 'Interactive Canvas',
  testId,
}: ZoomPanViewportProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [zoom, setZoom] = useState(initialZoom);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [isMaximized, setIsMaximized] = useState(false);
  const [dragging, setDragging] = useState(false);
  const dragStartRef = useRef<{ x: number; y: number; panX: number; panY: number } | null>(null);

  // Attach native non-passive wheel listener so mouse-wheel zooming never scrolls the outer page
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const handleWheel = (e: WheelEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const rect = el.getBoundingClientRect();
      const pointerX = e.clientX - rect.left;
      const pointerY = e.clientY - rect.top;

      setZoom((prevZoom) => {
        let nextZoom = prevZoom;
        setPan((prevPan) => {
          const transformed = computeWheelZoomTransform({
            deltaY: e.deltaY,
            currentZoom: prevZoom,
            panX: prevPan.x,
            panY: prevPan.y,
            pointerX,
            pointerY,
            minZoom,
            maxZoom,
          });
          nextZoom = transformed.zoom;
          return { x: transformed.panX, y: transformed.panY };
        });
        return nextZoom;
      });
    };

    el.addEventListener('wheel', handleWheel, { passive: false });
    return () => el.removeEventListener('wheel', handleWheel);
  }, [minZoom, maxZoom]);

  useEffect(() => {
    if (!isMaximized) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsMaximized(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isMaximized]);

  function handlePointerDown(e: ReactPointerEvent<HTMLDivElement>) {
    // Allow interactive clicks on buttons/nodes inside without locking drag unless dragging > 3px
    if ((e.target as HTMLElement).closest('button, a, input, select')) return;
    setDragging(true);
    dragStartRef.current = {
      x: e.clientX,
      y: e.clientY,
      panX: pan.x,
      panY: pan.y,
    };
  }

  function handlePointerMove(e: ReactPointerEvent<HTMLDivElement>) {
    if (!dragging || !dragStartRef.current) return;
    const dx = e.clientX - dragStartRef.current.x;
    const dy = e.clientY - dragStartRef.current.y;
    setPan({
      x: dragStartRef.current.panX + dx,
      y: dragStartRef.current.panY + dy,
    });
  }

  function handlePointerUp() {
    setDragging(false);
    dragStartRef.current = null;
  }

  function zoomBy(delta: number) {
    const el = containerRef.current;
    const cx = el ? el.clientWidth / 2 : 300;
    const cy = el ? el.clientHeight / 2 : 240;
    setZoom((prevZoom) => {
      const nextZoom = clampZoom(prevZoom + delta, minZoom, maxZoom);
      const ratio = nextZoom / prevZoom;
      setPan((prevPan) => ({
        x: Number((cx - (cx - prevPan.x) * ratio).toFixed(2)),
        y: Number((cy - (cy - prevPan.y) * ratio).toFixed(2)),
      }));
      return nextZoom;
    });
  }

  function resetView() {
    setZoom(initialZoom);
    setPan({ x: 0, y: 0 });
  }

  const shellClasses = isMaximized
    ? 'fixed inset-4 z-50 flex flex-col rounded-2xl border border-[#383838] bg-[#141416] p-4 shadow-[0_24px_80px_rgba(0,0,0,0.85)]'
    : 'flex flex-col rounded-2xl border border-[#303A70] bg-[#1B2045] p-4';

  return (
    <>
      {isMaximized && (
        <div
          className="fixed inset-0 z-40 bg-black/80 backdrop-blur-sm"
          onClick={() => setIsMaximized(false)}
          aria-hidden="true"
        />
      )}

      <div className={shellClasses} data-maximized={isMaximized ? 'true' : 'false'}>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2.5">{toolbarLeft}</div>

          <div className="flex flex-wrap items-center gap-1.5">
            {toolbarRight}

            <span className="mx-1 hidden text-[11px] text-[#8E8E98] xl:inline">
              Scroll to minimize/maximize · Drag to pan
            </span>

            <button
              type="button"
              onClick={() => zoomBy(-0.18)}
              aria-label={`Zoom out ${title}`}
              title="Minimize / Zoom out"
              className="rounded-lg border border-[#2E2E34] bg-[#202024] p-1.5 text-[#F0F2FF] transition-colors hover:border-[#42424A] hover:bg-[#28282D]"
            >
              <ZoomOut className="h-4 w-4" />
            </button>

            <span
              className="min-w-[3.1rem] text-center font-mono text-xs text-[#E4E4E7] tabular-nums"
              data-testid={testId ? `${testId}-zoom` : undefined}
            >
              {Math.round(zoom * 100)}%
            </span>

            <button
              type="button"
              onClick={() => zoomBy(0.18)}
              aria-label={`Zoom in ${title}`}
              title="Maximize / Zoom in"
              className="rounded-lg border border-[#2E2E34] bg-[#202024] p-1.5 text-[#F0F2FF] transition-colors hover:border-[#42424A] hover:bg-[#28282D]"
            >
              <ZoomIn className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={resetView}
              aria-label={`Reset ${title} view`}
              title="Reset zoom and pan"
              className="rounded-lg border border-[#2E2E34] bg-[#202024] p-1.5 text-[#AEB4D4] transition-colors hover:text-[#F0F2FF] hover:bg-[#28282D]"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>

            <button
              type="button"
              onClick={() => setIsMaximized((prev) => !prev)}
              aria-label={isMaximized ? `Minimize ${title}` : `Maximize ${title}`}
              title={isMaximized ? 'Minimize canvas (Esc)' : 'Maximize canvas'}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                isMaximized
                  ? 'border-[#7C83E8]/60 bg-[#7C83E8]/15 text-[#7C83E8]'
                  : 'border-[#2E2E34] bg-[#202024] text-[#F0F2FF] hover:border-[#42424A] hover:bg-[#28282D]'
              }`}
            >
              {isMaximized ? (
                <>
                  <Minimize2 className="h-3.5 w-3.5" />
                  Minimize
                </>
              ) : (
                <>
                  <Maximize2 className="h-3.5 w-3.5" />
                  Maximize
                </>
              )}
            </button>
          </div>
        </div>

        <div
          ref={containerRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerLeave={handlePointerUp}
          data-testid={testId}
          className={`kv-grid-bg relative overflow-hidden rounded-xl border border-[#25252A] bg-[#0D0D10] select-none ${
            dragging ? 'cursor-grabbing' : 'cursor-grab'
          } ${isMaximized ? 'flex-1 min-h-0' : heightClassName}`}
        >
          {children({ zoom, panX: pan.x, panY: pan.y })}
        </div>
      </div>
    </>
  );
}
