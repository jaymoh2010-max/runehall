import { useEffect, useMemo, useRef, useState, type CSSProperties, type RefObject } from "react";
import { pointerDotSize, pointerLabelSize } from "../../../shared/pointer";

export interface ScenePointerEntry {
  id: string;
  label: string;
  color: string;
  x: number;
  y: number;
  local?: boolean;
}

interface ScenePointerLayerProps {
  pointers: ScenePointerEntry[];
  gridSize: number;
  pan: { x: number; y: number };
  zoom: number;
}

interface ScenePointerEdgeHintsProps {
  pointers: ScenePointerEntry[];
  pan: { x: number; y: number };
  zoom: number;
  viewportRef: RefObject<HTMLDivElement | null>;
}

interface TrailPoint {
  x: number;
  y: number;
  at: number;
}

interface PointerRuntime {
  id: string;
  local: boolean;
  x: number;
  y: number;
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  startAt: number;
  endAt: number;
  trail: TrailPoint[];
}

/** How long each network snapshot is interpolated over, matching Owlbear. */
const INTERPOLATION_MS = 55;
/** Lifetime of a trail point; the tail fades out over this window. */
const TRAIL_DURATION_MS = 220;
const TRAIL_MIN_DISTANCE = 0.35;
const TRAIL_SEGMENTS = 16;
const EDGE_MARGIN = 6;

function trailGradientId(id: string) {
  return `scene-pointer-trail-${id.replace(/[^a-zA-Z0-9_-]/g, "")}`;
}

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value));
}

/** Index-sample a trail so long strokes stay cheap while keeping both ends. */
function sampleTrail(points: TrailPoint[], count: number): TrailPoint[] {
  if (points.length <= count) return points;
  const sampled: TrailPoint[] = [];
  for (let index = 0; index < count; index++) {
    sampled.push(points[Math.round((index * (points.length - 1)) / (count - 1))]);
  }
  return sampled;
}

/**
 * Build Owlbear's comet trail: a tapered polygon that starts as wide as the
 * dot at the head and narrows to a point at the tail.
 */
function pointerTrailGeometry(points: TrailPoint[], dotSize: number, zoom: number) {
  const sampled = sampleTrail(points, TRAIL_SEGMENTS);
  if (sampled.length < 2) return { path: "", length: 0 };
  const head = sampled[sampled.length - 1];
  const local = sampled.map((point) => ({
    x: (point.x - head.x) * zoom,
    y: (point.y - head.y) * zoom,
  }));
  const halfWidth = dotSize / 2;
  const left: string[] = [];
  const right: string[] = [];

  for (let index = 0; index < local.length; index++) {
    const point = local[index];
    const previous = local[Math.max(0, index - 1)];
    const next = local[Math.min(local.length - 1, index + 1)];
    let dx = next.x - previous.x;
    let dy = next.y - previous.y;
    const length = Math.hypot(dx, dy);
    if (length < 0.001) {
      dx = 0;
      dy = 1;
    } else {
      dx /= length;
      dy /= length;
    }
    const taper = index / (local.length - 1);
    const offset = halfWidth * taper;
    const nx = -dy * offset;
    const ny = dx * offset;
    left.push(`${(point.x + nx).toFixed(2)},${(point.y + ny).toFixed(2)}`);
    right.push(`${(point.x - nx).toFixed(2)},${(point.y - ny).toFixed(2)}`);
  }

  right.reverse();
  const tail = local[0];
  return {
    path: `M ${left.join(" L ")} L ${right.join(" L ")} Z`,
    length: Math.hypot(tail.x, tail.y),
  };
}

/** Owlbear-style pointer markers: solid dot, comet trail and name tag. */
export function ScenePointerLayer({ pointers, gridSize, pan, zoom }: ScenePointerLayerProps) {
  const runtimes = useRef(new Map<string, PointerRuntime>());
  const markerNodes = useRef(new Map<string, HTMLDivElement>());
  const trailGroups = useRef(new Map<string, SVGGElement>());
  const trailPaths = useRef(new Map<string, SVGPathElement>());
  const trailGradients = useRef(new Map<string, SVGRadialGradientElement>());
  const view = useRef({ pan, zoom });
  view.current = { pan, zoom };
  // Keep the dot readable at every zoom level instead of shrinking with the
  // map, while still following the scene's grid proportions at normal zoom.
  const dotSize = useMemo(
    () => Math.round(clamp(pointerDotSize(gridSize) * zoom, 14, 26)),
    [gridSize, zoom]
  );
  const labelSize = useMemo(() => pointerLabelSize(dotSize), [dotSize]);

  useEffect(() => {
    const now = performance.now();
    const active = new Set<string>();
    for (const pointer of pointers) {
      active.add(pointer.id);
      const runtime = runtimes.current.get(pointer.id);
      if (!runtime) {
        runtimes.current.set(pointer.id, {
          id: pointer.id,
          local: Boolean(pointer.local),
          x: pointer.x,
          y: pointer.y,
          fromX: pointer.x,
          fromY: pointer.y,
          toX: pointer.x,
          toY: pointer.y,
          startAt: now,
          endAt: now,
          trail: [],
        });
        continue;
      }
      runtime.local = Boolean(pointer.local);
      if (runtime.local) {
        // Your own pointer is already local input; it should sit under the
        // cursor exactly rather than chasing the network smoothing.
        runtime.x = pointer.x;
        runtime.y = pointer.y;
        runtime.fromX = pointer.x;
        runtime.fromY = pointer.y;
        runtime.toX = pointer.x;
        runtime.toY = pointer.y;
        runtime.startAt = now;
        runtime.endAt = now;
      } else if (runtime.toX !== pointer.x || runtime.toY !== pointer.y) {
        // Buffer each snapshot against the previous target, like Owlbear, so
        // the marker catches up instead of falling further behind.
        runtime.fromX = runtime.toX;
        runtime.fromY = runtime.toY;
        runtime.toX = pointer.x;
        runtime.toY = pointer.y;
        runtime.startAt = now;
        runtime.endAt = now + INTERPOLATION_MS;
      }
    }
    for (const id of [...runtimes.current.keys()]) {
      if (!active.has(id)) runtimes.current.delete(id);
    }
  }, [pointers]);

  useEffect(() => {
    let frame = 0;
    const animate = (now: number) => {
      frame = requestAnimationFrame(animate);
      const { pan: currentPan, zoom: currentZoom } = view.current;
      for (const runtime of runtimes.current.values()) {
        const progress =
          runtime.endAt <= runtime.startAt
            ? 1
            : clamp((now - runtime.startAt) / (runtime.endAt - runtime.startAt), 0, 1);
        runtime.x = runtime.fromX + (runtime.toX - runtime.fromX) * progress;
        runtime.y = runtime.fromY + (runtime.toY - runtime.fromY) * progress;
        const screenX = runtime.x * currentZoom + currentPan.x;
        const screenY = runtime.y * currentZoom + currentPan.y;

        const marker = markerNodes.current.get(runtime.id);
        if (marker) {
          marker.style.transform = `translate3d(${screenX}px, ${screenY}px, 0)`;
        }

        const last = runtime.trail[runtime.trail.length - 1];
        if (!last || Math.hypot(runtime.x - last.x, runtime.y - last.y) >= TRAIL_MIN_DISTANCE) {
          runtime.trail.push({ x: runtime.x, y: runtime.y, at: now });
        }
        const cutoff = now - TRAIL_DURATION_MS;
        while (runtime.trail.length && runtime.trail[0].at < cutoff) {
          runtime.trail.shift();
        }

        const group = trailGroups.current.get(runtime.id);
        const path = trailPaths.current.get(runtime.id);
        if (!group || !path) continue;
        group.setAttribute("transform", `translate(${screenX} ${screenY})`);
        if (runtime.trail.length < 2) {
          path.style.display = "none";
          continue;
        }
        const trail = pointerTrailGeometry(runtime.trail, dotSize, currentZoom);
        path.setAttribute("d", trail.path);
        path.style.display = "";
        trailGradients.current.get(runtime.id)?.setAttribute("r", trail.length.toFixed(2));
      }
    };
    frame = requestAnimationFrame(animate);
    return () => cancelAnimationFrame(frame);
  }, [dotSize]);

  return (
    <>
      <svg className="scene-pointer-trails" aria-hidden="true">
        <defs>
          {pointers.map((pointer) => (
            <radialGradient
              key={pointer.id}
              id={trailGradientId(pointer.id)}
              ref={(node) => {
                if (node) trailGradients.current.set(pointer.id, node);
                else trailGradients.current.delete(pointer.id);
              }}
              gradientUnits="userSpaceOnUse"
              cx="0"
              cy="0"
              r="1"
            >
              <stop offset="0" stopColor={pointer.color} stopOpacity="0.95" />
              <stop offset="0.6" stopColor={pointer.color} stopOpacity="0.45" />
              <stop offset="1" stopColor={pointer.color} stopOpacity="0" />
            </radialGradient>
          ))}
        </defs>
        {pointers.map((pointer) => (
          <g
            key={pointer.id}
            ref={(node) => {
              if (node) trailGroups.current.set(pointer.id, node);
              else trailGroups.current.delete(pointer.id);
            }}
          >
            <path
              ref={(node) => {
                if (node) trailPaths.current.set(pointer.id, node);
                else trailPaths.current.delete(pointer.id);
              }}
              fill={`url(#${trailGradientId(pointer.id)})`}
              style={{ display: "none" }}
            />
          </g>
        ))}
      </svg>
      <div className="scene-pointer-layer" aria-hidden="true">
        {pointers.map((pointer) => (
          <div
            key={pointer.id}
            ref={(node) => {
              if (node) markerNodes.current.set(pointer.id, node);
              else markerNodes.current.delete(pointer.id);
            }}
            className={`scene-ping ${pointer.local ? "is-local" : ""}`}
            style={
              {
                "--pointer-color": pointer.color,
                "--pointer-size": `${dotSize}px`,
                "--pointer-label-size": `${labelSize}px`,
              } as CSSProperties
            }
          >
            <span className="scene-ping-dot" />
            {!pointer.local && pointer.label ? (
              <em className="scene-ping-name">{pointer.label}</em>
            ) : null}
          </div>
        ))}
      </div>
    </>
  );
}

/**
 * When a remote pointer leaves the visible map, pin its name tag to the edge
 * with a beak aimed at the pointer, the same awareness cue Owlbear uses.
 */
export function ScenePointerEdgeHints({
  pointers,
  pan,
  zoom,
  viewportRef,
}: ScenePointerEdgeHintsProps) {
  const [size, setSize] = useState({ width: 0, height: 0 });

  useEffect(() => {
    const element = viewportRef.current;
    if (!element) return;
    const update = () => setSize({ width: element.clientWidth, height: element.clientHeight });
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, [viewportRef]);

  if (!size.width || !size.height) return null;
  const halfWidth = size.width / 2;
  const halfHeight = size.height / 2;

  return (
    <div className="scene-pointer-edge-layer" aria-hidden="true">
      {pointers.map((pointer) => {
        if (pointer.local) return null;
        const screenX = pointer.x * zoom + pan.x;
        const screenY = pointer.y * zoom + pan.y;
        if (
          screenX >= EDGE_MARGIN &&
          screenX <= size.width - EDGE_MARGIN &&
          screenY >= EDGE_MARGIN &&
          screenY <= size.height - EDGE_MARGIN
        ) {
          return null;
        }

        const dx = screenX - halfWidth;
        const dy = screenY - halfHeight;
        const tx = Math.abs(dx) > 0.001 ? (halfWidth - EDGE_MARGIN) / Math.abs(dx) : Infinity;
        const ty = Math.abs(dy) > 0.001 ? (halfHeight - EDGE_MARGIN) / Math.abs(dy) : Infinity;
        const t = Math.min(tx, ty);
        let left = halfWidth + dx * t;
        let top = halfHeight + dy * t;
        let side: "left" | "right" | "top" | "bottom";
        if (tx <= ty) {
          side = dx < 0 ? "left" : "right";
          left = side === "left" ? EDGE_MARGIN : size.width - EDGE_MARGIN;
          top = clamp(top, EDGE_MARGIN, size.height - EDGE_MARGIN);
        } else {
          side = dy < 0 ? "top" : "bottom";
          top = side === "top" ? EDGE_MARGIN : size.height - EDGE_MARGIN;
          left = clamp(left, EDGE_MARGIN, size.width - EDGE_MARGIN);
        }

        return (
          <div
            key={pointer.id}
            className={`scene-pointer-edge-hint is-${side}`}
            style={
              {
                left,
                top,
                "--pointer-color": pointer.color,
              } as CSSProperties
            }
          >
            {pointer.label}
          </div>
        );
      })}
    </div>
  );
}
