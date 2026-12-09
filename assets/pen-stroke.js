// Stage 1.37: smoother pen lines for signatures. Points are joined with gentle curves instead of
// straight lines, every point the pointer reports is used, and the line thins a little when moving fast.
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

/** Draws one stroke ({ points: [[x, y, t]], color, width }) onto a 2D context. */
export function drawStroke(ctx, stroke) {
  const pts = stroke.points;
  if (!pts.length) return;
  ctx.save();
  ctx.strokeStyle = ctx.fillStyle = stroke.color;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (pts.length === 1) {
    ctx.beginPath();
    ctx.arc(pts[0][0], pts[0][1], stroke.width / 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    return;
  }
  const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  let width = stroke.width;
  let from = pts[0];
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    const speed = Math.hypot(b[0] - a[0], b[1] - a[1]) / Math.max(1, b[2] - a[2]) / (stroke.scale || 1);
    const target = stroke.width * clamp(1.15 - speed * 0.25, 0.6, 1.15);
    width = width * 0.75 + target * 0.25;
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.moveTo(from[0], from[1]);
    if (i === pts.length - 1) ctx.quadraticCurveTo(a[0], a[1], b[0], b[1]);
    else {
      const m = mid(a, b);
      if (i === 1) ctx.lineTo(m[0], m[1]); else ctx.quadraticCurveTo(a[0], a[1], m[0], m[1]);
      from = m;
    }
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * Lets the person draw strokes on a canvas with mouse, pen or finger.
 * point(event) turns a pointer event into canvas coordinates.
 */
export function attachPen(canvas, { point, color, width, scale = 1, onChange }) {
  const ctx = canvas.getContext('2d');
  const strokes = [];
  let current;
  const redraw = () => {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    for (const stroke of strokes) drawStroke(ctx, stroke);
  };
  const add = event => {
    const list = event.getCoalescedEvents?.().length ? event.getCoalescedEvents() : [event];
    for (const item of list) {
      const [x, y] = point(item);
      const last = current.points[current.points.length - 1];
      // Ignore tiny jitters; they make a line look shaky.
      if (last && Math.hypot(x - last[0], y - last[1]) < 1.2 * scale) continue;
      current.points.push([x, y, item.timeStamp || performance.now()]);
    }
  };
  canvas.addEventListener('pointerdown', event => {
    if (event.button > 0) return;
    event.preventDefault();
    canvas.setPointerCapture(event.pointerId);
    current = { points: [], color: color(), width: width(), scale, id: event.pointerId };
    strokes.push(current);
    add(event);
    redraw();
  });
  canvas.addEventListener('pointermove', event => {
    if (!current || event.pointerId !== current.id) return;
    add(event);
    redraw();
  });
  const end = event => {
    if (!current || event.pointerId !== current.id) return;
    current = undefined;
    onChange?.(strokes.length);
  };
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointercancel', end);
  return {
    get count() { return strokes.length; },
    undo() { strokes.pop(); redraw(); onChange?.(strokes.length); },
    clear() { strokes.length = 0; current = undefined; redraw(); onChange?.(0); },
    redraw
  };
}
