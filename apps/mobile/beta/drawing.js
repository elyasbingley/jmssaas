const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
function frame(box, ratio, zoom = 1, dx = 0, dy = 0) {
  const w = Math.min(box.width, box.height * ratio) * zoom,
    h = w / ratio;
  const mx = Math.max(0, (w - box.width) / 2),
    my = Math.max(0, (h - box.height) / 2);
  return {
    width: w,
    height: h,
    left: (box.width - w) / 2 + clamp(dx, -mx, mx),
    top: (box.height - h) / 2 + clamp(dy, -my, my),
  };
}
function point(f, x, y) {
  return [
    clamp((x - f.left) / f.width, 0, 1),
    clamp((y - f.top) / f.height, 0, 1),
  ];
}
function shift(points, dx, dy) {
  for (const [x, y] of points) {
    dx = clamp(dx, -x, 1 - x);
    dy = clamp(dy, -y, 1 - y);
  }
  return points.map(([x, y]) => [x + dx, y + dy]);
}
function arrow(x, y, u, v, width) {
  const a = Math.atan2(v - y, u - x),
    len = Math.min(Math.hypot(v - y, u - x) * 0.55, 5 * width + 9);
  const wing = (b) => [u - len * Math.cos(b), v - len * Math.sin(b)].join(" ");
  return (
    "M" +
    x +
    " " +
    y +
    "L" +
    u +
    " " +
    v +
    " M" +
    wing(a - 0.55) +
    "L" +
    u +
    " " +
    v +
    "L" +
    wing(a + 0.55)
  );
}
function page(offset, width, count) {
  return clamp(Math.round(offset / width), 0, count - 1);
}
module.exports = { clamp, frame, point, shift, arrow, page };
