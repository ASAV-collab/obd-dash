// ---------------------------------------------------------------------------
// gauge.js - draws a round analog gauge (like a real dashboard) on a <canvas>.
//
//   const g = new Gauge(canvas, { title: 'RPM', min: 0, max: 8000, ... });
//   g.set(3200);          // needle glides to 3200
//   g.set(null);          // shows "--" (no value yet)
//   g.setUnsupported();   // dims it: "Not on this car"
// ---------------------------------------------------------------------------

const START = Math.PI * 0.75;   // needle angle at the minimum (lower left)
const SWEEP = Math.PI * 1.5;    // 270 degrees of travel

const all = new Set();          // every gauge, so one animation loop moves them all

function css(name, fallback) {
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return v || fallback;
}

export class Gauge {
  /**
   * @param {HTMLCanvasElement} canvas
   * @param {object} o  options:
   *   title, unit, min, max, major (number between big ticks), minor (small ticks per big one),
   *   warn (value where yellow starts), danger (value where red starts),
   *   low (true = red zone is at the LOW end, like a fuel gauge),
   *   labelDiv (divide tick labels, e.g. 1000 for RPM "x1000"), decimals
   */
  constructor(canvas, o) {
    this.c = canvas;
    this.o = o;
    this.target = null;
    this.shown = o.min;
    this.unsupported = false;
    all.add(this);
    new ResizeObserver(() => this.draw()).observe(canvas);
    this.draw();
    startLoop();
  }

  configure(o) { Object.assign(this.o, o); this.shown = Math.max(this.o.min, Math.min(this.o.max, this.shown)); this.draw(); }
  set(value) { this.unsupported = false; this.target = value; }
  setUnsupported() { this.unsupported = true; this.target = null; this.draw(); }

  /** Fraction 0..1 of the way round the dial. */
  frac(v) { const { min, max } = this.o; return Math.max(0, Math.min(1, (v - min) / (max - min))); }

  step() {
    const goal = this.target ?? this.o.min;
    const diff = goal - this.shown;
    if (Math.abs(diff) < (this.o.max - this.o.min) / 2000) { if (this.shown !== goal) { this.shown = goal; this.draw(); } return; }
    this.shown += diff * 0.22;      // ease toward the new value
    this.draw();
  }

  draw() {
    const c = this.c;
    const dpr = window.devicePixelRatio || 1;
    const w = c.clientWidth; const h = c.clientHeight;
    if (!w || !h) return;
    if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); }
    const x = c.getContext('2d');
    x.setTransform(dpr, 0, 0, dpr, 0, 0);
    x.clearRect(0, 0, w, h);

    const o = this.o;
    const r = Math.min(w, h * 1.08) / 2 - 4;
    const cx = w / 2; const cy = h / 2 + r * 0.06;
    const text = css('--text', '#e9eef6');
    const muted = css('--muted', '#8b96a8');
    const accent = css('--accent', '#ff6a2b');
    const dim = this.unsupported;

    // Dial face.
    const face = x.createRadialGradient(cx, cy - r * 0.3, r * 0.1, cx, cy, r);
    face.addColorStop(0, '#1c2433'); face.addColorStop(1, '#0c1119');
    x.beginPath(); x.arc(cx, cy, r, 0, Math.PI * 2); x.fillStyle = face; x.fill();
    x.lineWidth = Math.max(1, r * 0.02); x.strokeStyle = '#2a3446'; x.stroke();

    // Colored zones (green/yellow/red band).
    const band = (from, to, color) => {
      x.beginPath();
      x.arc(cx, cy, r * 0.86, START + SWEEP * this.frac(from), START + SWEEP * this.frac(to));
      x.lineWidth = r * 0.06; x.strokeStyle = color; x.stroke();
    };
    band(o.min, o.max, '#263042');
    if (!dim) {
      if (o.low) {
        if (o.danger !== undefined) band(o.min, o.danger, css('--danger', '#ff4d4f'));
        if (o.warn !== undefined) band(o.danger ?? o.min, o.warn, css('--warn', '#ffb020'));
      } else {
        if (o.warn !== undefined) band(o.warn, o.danger ?? o.max, css('--warn', '#ffb020'));
        if (o.danger !== undefined) band(o.danger, o.max, css('--danger', '#ff4d4f'));
      }
    }

    // Tick marks and numbers.
    const majors = Math.round((o.max - o.min) / o.major);
    const minor = o.minor ?? 5;
    x.lineCap = 'round';
    for (let i = 0; i <= majors * minor; i++) {
      const a = START + (SWEEP * i) / (majors * minor);
      const big = i % minor === 0;
      const r1 = r * (big ? 0.72 : 0.78); const r2 = r * 0.83;
      x.beginPath();
      x.moveTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
      x.lineTo(cx + Math.cos(a) * r2, cy + Math.sin(a) * r2);
      x.lineWidth = big ? r * 0.025 : r * 0.012;
      x.strokeStyle = dim ? '#3a4456' : big ? text : muted;
      x.stroke();
      if (big) {
        const v = o.min + (i / minor) * o.major;
        const label = o.labelDiv ? +(v / o.labelDiv).toFixed(1) : Math.round(v);
        x.fillStyle = dim ? '#3a4456' : text;
        x.font = `600 ${Math.max(9, r * 0.13)}px system-ui, sans-serif`;
        x.textAlign = 'center'; x.textBaseline = 'middle';
        x.fillText(label, cx + Math.cos(a) * r * 0.58, cy + Math.sin(a) * r * 0.58);
      }
    }

    // Title (top) and digital readout (bottom).
    x.textAlign = 'center';
    x.fillStyle = dim ? '#4a5568' : muted;
    x.font = `600 ${Math.max(10, r * 0.12)}px system-ui, sans-serif`;
    x.fillText(o.title + (o.labelDiv ? ` ×${o.labelDiv}` : ''), cx, cy - r * 0.3);

    const hasValue = this.target !== null && this.target !== undefined && !dim;
    x.fillStyle = dim ? '#4a5568' : text;
    x.font = `700 ${Math.max(14, r * (dim ? 0.13 : 0.26))}px system-ui, sans-serif`;
    const readout = dim ? 'Not on this car' : hasValue ? this.target.toFixed(o.decimals ?? 0) : '--';
    x.fillText(readout, cx, cy + r * 0.42);
    if (!dim) {
      x.fillStyle = muted;
      x.font = `500 ${Math.max(9, r * 0.11)}px system-ui, sans-serif`;
      x.fillText(o.unit || '', cx, cy + r * 0.64);
    }

    // Needle.
    if (!dim) {
      const a = START + SWEEP * this.frac(this.shown);
      x.save();
      x.translate(cx, cy); x.rotate(a);
      x.beginPath();
      x.moveTo(-r * 0.12, -r * 0.025); x.lineTo(r * 0.8, -r * 0.006);
      x.lineTo(r * 0.8, r * 0.006); x.lineTo(-r * 0.12, r * 0.025); x.closePath();
      x.fillStyle = hasValue ? accent : '#5a6578';
      x.shadowColor = hasValue ? accent : 'transparent'; x.shadowBlur = r * 0.06;
      x.fill();
      x.restore();
      x.beginPath(); x.arc(cx, cy, r * 0.07, 0, Math.PI * 2); x.fillStyle = '#2b3547'; x.fill();
      x.beginPath(); x.arc(cx, cy, r * 0.035, 0, Math.PI * 2); x.fillStyle = hasValue ? accent : '#5a6578'; x.fill();
    }
  }
}

let running = false;
function startLoop() {
  if (running) return;
  running = true;
  const tick = () => { all.forEach((g) => { if (g.c.isConnected) g.step(); else all.delete(g); }); requestAnimationFrame(tick); };
  requestAnimationFrame(tick);
}
