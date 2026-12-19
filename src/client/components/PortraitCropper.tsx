import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { Expand, RotateCcw } from "lucide-react";
import {
  centerPortraitCrop,
  defaultPortraitCrop,
  drawPortraitCrop,
  fitWholePortraitCrop,
  movePortraitCrop,
  portraitCropLimits,
  portraitView,
  resizePortraitCrop,
  resizePortraitCropFromCorner,
  type PortraitCorner,
  type PortraitCrop,
} from "../portraitCrop";
import { Button } from "./ui";

const STAGE_MAX_HEIGHT = 380;
const PREVIEW_SIZE = 132;
const TOKEN_PREVIEW_SIZE = 48;
const LOW_RES_SIZE = 200;
const CORNERS: PortraitCorner[] = ["nw", "ne", "sw", "se"];

type Drag =
  | {
      kind: "move";
      pointerId: number;
      startX: number;
      startY: number;
      crop: PortraitCrop;
    }
  | {
      kind: "resize";
      pointerId: number;
      corner: PortraitCorner;
      crop: PortraitCrop;
    };

function CropPreview({
  image,
  crop,
  size,
  className,
}: {
  image: HTMLImageElement;
  crop: PortraitCrop;
  size: number;
  className: string;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context) return;
    const ratio = window.devicePixelRatio || 1;
    const pixels = Math.round(size * ratio);
    if (canvas.width !== pixels) canvas.width = pixels;
    if (canvas.height !== pixels) canvas.height = pixels;
    drawPortraitCrop(context, image, crop, pixels);
  }, [image, crop, size]);
  return <canvas ref={ref} className={className} style={{ width: size, height: size }} />;
}

export function PortraitCropper({
  image,
  src,
  crop,
  onChange,
}: {
  image: HTMLImageElement;
  src: string;
  crop: PortraitCrop;
  onChange: (crop: PortraitCrop) => void;
}) {
  const width = image.naturalWidth;
  const height = image.naturalHeight;
  const view = portraitView(width, height);
  const limits = portraitCropLimits(width, height);
  const short = Math.min(width, height);

  const wrapRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<Drag | null>(null);
  const cropRef = useRef(crop);
  cropRef.current = crop;
  const [available, setAvailable] = useState(420);

  useLayoutEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    // Leave room for the frame's padding and border around the stage.
    const measure = () => setAvailable(Math.max(160, wrap.clientWidth - 24));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(wrap);
    return () => observer.disconnect();
  }, []);

  const scale = Math.min(available / view.width, STAGE_MAX_HEIGHT / view.height);
  const stageWidth = view.width * scale;
  const stageHeight = view.height * scale;

  // Wheel zoom needs a non-passive listener so the modal does not scroll underneath.
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const current = cropRef.current;
      const factor = Math.exp(event.deltaY * 0.0015);
      onChange(resizePortraitCrop(width, height, current, current.size * factor));
    };
    stage.addEventListener("wheel", onWheel, { passive: false });
    return () => stage.removeEventListener("wheel", onWheel);
  }, [width, height, onChange]);

  const toImagePoint = (clientX: number, clientY: number) => {
    const rect = stageRef.current?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };
    return {
      x: view.x + (clientX - rect.left) / scale,
      y: view.y + (clientY - rect.top) / scale,
    };
  };

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.preventDefault();
    const target = event.target as HTMLElement;
    const corner = target.dataset.corner as PortraitCorner | undefined;
    event.currentTarget.setPointerCapture(event.pointerId);
    if (corner) {
      dragRef.current = { kind: "resize", pointerId: event.pointerId, corner, crop };
      return;
    }
    let start = crop;
    if (!target.closest(".portrait-crop-box")) {
      // Clicking outside the box jumps it there, then keeps dragging.
      const point = toImagePoint(event.clientX, event.clientY);
      start = centerPortraitCrop(width, height, crop, point.x, point.y);
      onChange(start);
    }
    dragRef.current = {
      kind: "move",
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      crop: start,
    };
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    if (drag.kind === "move") {
      onChange(
        movePortraitCrop(
          width,
          height,
          drag.crop,
          (event.clientX - drag.startX) / scale,
          (event.clientY - drag.startY) / scale
        )
      );
    } else {
      onChange(
        resizePortraitCropFromCorner(
          width,
          height,
          drag.crop,
          drag.corner,
          toImagePoint(event.clientX, event.clientY)
        )
      );
    }
  };

  const endDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (dragRef.current?.pointerId === event.pointerId) dragRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const step = crop.size * (event.shiftKey ? 0.1 : 0.02);
    const moves: Record<string, [number, number]> = {
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
      ArrowUp: [0, -step],
      ArrowDown: [0, step],
    };
    const move = moves[event.key];
    if (move) {
      event.preventDefault();
      onChange(movePortraitCrop(width, height, crop, move[0], move[1]));
      return;
    }
    if (event.key === "+" || event.key === "=") {
      event.preventDefault();
      onChange(resizePortraitCrop(width, height, crop, crop.size / 1.1));
    } else if (event.key === "-" || event.key === "_") {
      event.preventDefault();
      onChange(resizePortraitCrop(width, height, crop, crop.size * 1.1));
    }
  };

  // The slider works in log space so fine control is even across the whole range.
  const zoom = short / crop.size;
  const minZoom = short / limits.max;
  const maxZoom = short / limits.min;
  const lowRes = crop.size < LOW_RES_SIZE;

  return (
    <div className="portrait-crop-layout">
      <div className="portrait-crop-main" ref={wrapRef}>
        <div
          className="portrait-crop-frame"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
        >
          <div
            ref={stageRef}
            className="portrait-crop-stage"
            style={{ width: stageWidth, height: stageHeight }}
          >
            <img
              src={src}
              alt=""
              draggable={false}
              className="portrait-crop-source"
              style={{
                left: -view.x * scale,
                top: -view.y * scale,
                width: width * scale,
                height: height * scale,
              }}
            />
            <div
              className="portrait-crop-box"
              role="group"
              tabIndex={0}
              aria-label="Crop area. Drag to move, drag a corner to resize. Arrow keys move it; plus and minus zoom."
              onKeyDown={onKeyDown}
              style={{
                left: (crop.x - view.x) * scale,
                top: (crop.y - view.y) * scale,
                width: crop.size * scale,
                height: crop.size * scale,
              }}
            >
              <span className="portrait-crop-ring" aria-hidden="true" />
              {CORNERS.map((corner) => (
                <span
                  key={corner}
                  className={`portrait-crop-handle is-${corner}`}
                  data-corner={corner}
                  aria-hidden="true"
                />
              ))}
            </div>
          </div>
        </div>
        <p className="tiny muted portrait-crop-hint">
          Drag the square to move it, drag a corner or scroll to resize, or click anywhere on the
          picture to jump there. Areas outside the picture are filled with a dark backdrop.
        </p>
      </div>
      <div className="portrait-crop-controls">
        <div className="portrait-crop-previews">
          <figure>
            <CropPreview
              image={image}
              crop={crop}
              size={PREVIEW_SIZE}
              className="portrait-crop-preview"
            />
            <figcaption>Portrait</figcaption>
          </figure>
          <figure>
            <CropPreview
              image={image}
              crop={crop}
              size={TOKEN_PREVIEW_SIZE}
              className="portrait-crop-preview is-token"
            />
            <figcaption>Token</figcaption>
          </figure>
        </div>
        <label className="portrait-zoom">
          <span>
            Zoom <strong>{zoom.toFixed(2)}×</strong>
          </span>
          <input
            type="range"
            aria-label="Zoom"
            min={Math.log(minZoom)}
            max={Math.log(maxZoom)}
            step={0.001}
            value={Math.log(zoom)}
            onChange={(event) =>
              onChange(
                resizePortraitCrop(
                  width,
                  height,
                  crop,
                  short / Math.exp(Number(event.target.value))
                )
              )
            }
          />
        </label>
        <div className="portrait-crop-actions">
          <Button
            type="button"
            size="sm"
            variant="ghost"
            icon={<Expand size={13} />}
            disabled={width === height}
            onClick={() => onChange(fitWholePortraitCrop(width, height))}
          >
            Fit whole image
          </Button>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            icon={<RotateCcw size={13} />}
            onClick={() => onChange(defaultPortraitCrop(width, height))}
          >
            Reset
          </Button>
        </div>
        <p className="tiny muted">
          Source {width} × {height}px · crop {Math.round(crop.size)}px · exported at 512 × 512.
        </p>
        {lowRes ? (
          <p className="tiny portrait-crop-warning">
            This crop is small, so the portrait may look soft. Zoom out a little or use a larger
            image.
          </p>
        ) : null}
      </div>
    </div>
  );
}
