import type { CanvasPoint, CursorPacket, StrokePacket } from '@activity/shared';

export const PAPER_BG = '#fffdf9';

function pointPressure(pt: CanvasPoint): number | null {
  return pt.length >= 3 && typeof pt[2] === 'number' ? pt[2] : null;
}

/**
 * Renders a list of normalized (0..1) strokes onto a 2D canvas context with:
 * - Midpoint quadratic Bezier curve smoothing
 * - Optional stylus pressure width modulation (when points carry a 3rd pressure value)
 * - Optional fading-ink decay (fadeAfterMs)
 */
export function renderStrokes(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  strokes: StrokePacket[],
  fadeMs: number | null,
  now: number,
): void {
  const minDim = Math.min(w, h);

  for (const stroke of strokes) {
    const pts = stroke.points;
    if (pts.length === 0) continue;

    let alpha = 1;
    if (fadeMs && fadeMs > 0) {
      const age = now - stroke.createdAt;
      if (age >= fadeMs) continue;
      alpha = Math.max(0, 1 - age / fadeMs);
    }

    const baseWidth = Math.max(2, stroke.widthRatio * minDim);
    const hasPressure = pts.some((p) => pointPressure(p) !== null);

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = stroke.color;
    ctx.fillStyle = stroke.color;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    if (pts.length === 1) {
      const p0 = pointPressure(pts[0]);
      const radius = (p0 !== null ? baseWidth * (0.45 + 0.9 * p0) : baseWidth) / 2;
      ctx.beginPath();
      ctx.arc(pts[0][0] * w, pts[0][1] * h, Math.max(1.5, radius), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      continue;
    }

    if (!hasPressure) {
      // Fast single-path smooth midpoint quadratic Bezier stroke
      ctx.lineWidth = baseWidth;
      ctx.beginPath();
      ctx.moveTo(pts[0][0] * w, pts[0][1] * h);
      for (let i = 1; i < pts.length - 1; i++) {
        const xc = ((pts[i][0] + pts[i + 1][0]) / 2) * w;
        const yc = ((pts[i][1] + pts[i + 1][1]) / 2) * h;
        ctx.quadraticCurveTo(pts[i][0] * w, pts[i][1] * h, xc, yc);
      }
      const last = pts[pts.length - 1];
      ctx.lineTo(last[0] * w, last[1] * h);
      ctx.stroke();
      ctx.restore();
      continue;
    }

    // Stylus pressure-sensitive segmented quadratic rendering
    let prevMidX = pts[0][0] * w;
    let prevMidY = pts[0][1] * h;
    for (let i = 1; i < pts.length; i++) {
      const cur = pts[i];
      const prev = pts[i - 1];
      const next = pts[i + 1];

      const endX = next ? ((cur[0] + next[0]) / 2) * w : cur[0] * w;
      const endY = next ? ((cur[1] + next[1]) / 2) * h : cur[1] * h;
      const pCur = pointPressure(cur) ?? pointPressure(prev) ?? 0.5;
      const segWidth = Math.max(1.5, baseWidth * (0.42 + 0.95 * pCur));

      ctx.lineWidth = segWidth;
      ctx.beginPath();
      ctx.moveTo(prevMidX, prevMidY);
      ctx.quadraticCurveTo(cur[0] * w, cur[1] * h, endX, endY);
      ctx.stroke();

      prevMidX = endX;
      prevMidY = endY;
    }

    ctx.restore();
  }
}

/**
 * Renders a high-contrast live brush-size cursor ring + precision center crosshair dot
 * so stylus/tablet users (including screenless Wacom/Huion pads watching the TV)
 * always see exact pen landing position and brush size.
 */
export function renderBrushCursor(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  cursor: CursorPacket,
): void {
  const cx = cursor.x * w;
  const cy = cursor.y * h;
  const minDim = Math.min(w, h);
  const brushRadius = Math.max(4, (cursor.widthRatio * minDim) / 2);
  const ringRadius = Math.max(6, brushRadius);
  const isEraser = cursor.color.toLowerCase() === PAPER_BG;

  ctx.save();

  // Translucent brush preview fill
  ctx.beginPath();
  ctx.arc(cx, cy, brushRadius, 0, Math.PI * 2);
  ctx.fillStyle = isEraser ? 'rgba(255, 255, 255, 0.72)' : cursor.color;
  ctx.globalAlpha = isEraser ? 0.7 : cursor.drawing ? 0.35 : 0.22;
  ctx.fill();

  // High-contrast double ring (white outer halo + crisp dark/accent ring)
  ctx.globalAlpha = 0.95;
  ctx.beginPath();
  ctx.arc(cx, cy, ringRadius + 1.5, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)';
  ctx.lineWidth = 3;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(cx, cy, ringRadius, 0, Math.PI * 2);
  ctx.strokeStyle = isEraser ? '#dc2626' : cursor.drawing ? '#111827' : '#2563eb';
  ctx.lineWidth = 1.8;
  if (isEraser) {
    ctx.setLineDash([4, 3]);
  }
  ctx.stroke();
  ctx.setLineDash([]);

  // Subtle hover crosshair ticks outside ring when hovering before pen-down
  if (!cursor.drawing) {
    const tickStart = ringRadius + 4;
    const tickEnd = ringRadius + 9;
    ctx.strokeStyle = 'rgba(17, 24, 39, 0.75)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(cx - tickEnd, cy);
    ctx.lineTo(cx - tickStart, cy);
    ctx.moveTo(cx + tickStart, cy);
    ctx.lineTo(cx + tickEnd, cy);
    ctx.moveTo(cx, cy - tickEnd);
    ctx.lineTo(cx, cy - tickStart);
    ctx.moveTo(cx, cy + tickStart);
    ctx.lineTo(cx, cy + tickEnd);
    ctx.stroke();
  }

  // Exact center landing dot
  ctx.beginPath();
  ctx.arc(cx, cy, 2.2, 0, Math.PI * 2);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.beginPath();
  ctx.arc(cx, cy, 1.4, 0, Math.PI * 2);
  ctx.fillStyle = '#111827';
  ctx.fill();

  ctx.restore();
}
