// The Lantern Path on the phone: the day is a trail through a valley and every task is a lantern on it.
// The focus lantern burns down for the task you are on, the path scrolls sideways through the day
// (time is distance), and lighting a lantern marks its task done. Everything reads live task data.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { ArrowRight, Check, Clock3, PenLine, Repeat2 } from 'lucide-react';
import { setTaskCompleted } from '../modules/taskActions';
import { taskDuration } from '../modules/listDrag';
import { formatTimeRangeDisplay } from '../modules/timeUtils';
import { addDays, parseISODate } from '../modules/dateUtils';
import { useTaskSelection } from './TaskSelection';
import type { Task, Theme } from '../types';

export const toMinutes = (time: string) => {
  const [hours, minutes] = time.split(':').map(Number);
  return hours * 60 + minutes;
};

const clock12 = (m: number) => {
  const total = Math.round(m);
  const h = Math.floor(total / 60) % 24;
  return `${h % 12 || 12}:${String(total % 60).padStart(2, '0')}`;
};
const period = (m: number) => (Math.floor(Math.round(m) / 60) % 24 >= 12 ? 'PM' : 'AM');
export const time12 = (m: number) => `${clock12(m)} ${period(m)}`;

export const minutesLabel = (m: number) => {
  const mins = Math.max(1, Math.round(m));
  return mins >= 60 ? `${Math.floor(mins / 60)} h ${mins % 60} min` : `${mins} min`;
};

// Milliseconds since local midnight, ticking every second while a lantern is burning
export function useSecondClock(active: boolean): number {
  const read = () => {
    const d = new Date();
    return ((d.getHours() * 60 + d.getMinutes()) * 60 + d.getSeconds()) * 1000 + d.getMilliseconds();
  };
  const [now, setNow] = useState(read);
  useEffect(() => {
    const tick = () => setNow(read());
    tick();
    if (!active) return;
    const timer = window.setInterval(tick, 1000);
    document.addEventListener('visibilitychange', tick);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', tick);
    };
  }, [active]);
  return now;
}

// Tasks that were just ticked done, so their lanterns can play the ignite once
function useJustLit(tasks: Task[]): Set<string> {
  const previous = useRef<Map<string, boolean> | null>(null);
  const [lit, setLit] = useState<Set<string>>(() => new Set());
  useEffect(() => {
    const before = previous.current;
    previous.current = new Map(tasks.map(t => [t.id, t.completed]));
    if (!before) return;
    const fresh = tasks.filter(t => t.completed && before.get(t.id) === false).map(t => t.id);
    if (!fresh.length) return;
    setLit(current => new Set([...current, ...fresh]));
    window.setTimeout(() => {
      setLit(current => {
        const next = new Set(current);
        fresh.forEach(id => next.delete(id));
        return next;
      });
    }, 1300);
  }, [tasks]);
  return lit;
}

// ---------- Seeded valley shapes ----------

export function seeded(seed: number) {
  let s = seed >>> 0;
  return () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296;
}

function ridgeYAt(x: number, base: number, amp: number, seed: number, freq = 1) {
  return base - amp * (0.52 * Math.sin(x * 0.0052 * freq + seed) + 0.3 * Math.sin(x * 0.0121 * freq + seed * 1.7) + 0.18 * Math.sin(x * 0.029 * freq + seed * 2.9));
}

function ridgePath(width: number, height: number, base: number, amp: number, seed: number, freq = 1, step = 6) {
  let d = `M0,${height}`;
  for (let x = 0; x <= width + step; x += step) d += ` L${x},${ridgeYAt(x, base, amp, seed, freq).toFixed(1)}`;
  return `${d} L${width + step},${height} Z`;
}

const treePath = (x: number, y: number, h: number, w: number) =>
  `M${x},${y - h} C${x + w * 0.18},${y - h * 0.62} ${x + w * 0.52},${y - h * 0.28} ${x + w * 0.36},${y} L${x - w * 0.36},${y} C${x - w * 0.52},${y - h * 0.28} ${x - w * 0.18},${y - h * 0.62} ${x},${y - h} Z`;

// A pine in three drooping tiers with a short trunk; `lit` is the side of each tier that faces the light
function pine(x: number, y: number, h: number, w: number, trunk: boolean) {
  const f = (n: number) => n.toFixed(1);
  let d = trunk ? `M${f(x - h * 0.035)},${f(y)} h${f(h * 0.07)} v${f(-h * 0.14)} h${f(-h * 0.07)} Z` : '';
  let lit = '';
  for (let k = 0; k < 3; k++) {
    const apex = y - h + k * h * 0.2;
    const base = y - h * (0.56 - k * 0.22) - (trunk ? h * 0.06 : 0);
    const hw = w * (0.36 + k * 0.2);
    d += ` M${f(x)},${f(apex)} L${f(x + hw)},${f(base)} Q${f(x)},${f(base - h * 0.07)} ${f(x - hw)},${f(base)} Z`;
    lit += ` M${f(x)},${f(apex)} L${f(x + hw)},${f(base)} Q${f(x + hw * 0.55)},${f(base - h * 0.05)} ${f(x + hw * 0.12)},${f(base - h * 0.06)} Z`;
  }
  return { d, lit };
}

const STARS = (() => {
  const r = seeded(7);
  return Array.from({ length: 46 }, (_, i) => ({
    x: r() * 100,
    y: r() * 62,
    r: r() * 0.9 + 0.35,
    o: 0.45 + r() * 0.55,
    twinkle: i % 6 === 0 ? r() * 4 : null
  }));
})();

export function LanternSky() {
  return (
    <div className="lp-sky" aria-hidden="true">
      <div className="lp-sky-l lp-sky-day" />
      <div className="lp-sky-l lp-sky-night" />
      <svg className="lp-stars" width="100%" height="100%">
        {STARS.map((s, i) => (
          <circle
            key={i}
            cx={`${s.x.toFixed(2)}%`}
            cy={`${s.y.toFixed(2)}%`}
            r={s.r.toFixed(2)}
            opacity={s.o.toFixed(2)}
            className={s.twinkle === null ? undefined : 'lp-twinkle'}
            style={s.twinkle === null ? undefined : { animationDelay: `${s.twinkle.toFixed(2)}s` }}
          />
        ))}
      </svg>
    </div>
  );
}

// ---------- Header: the horizon dial ----------

export function HorizonDial({ theme, onSetTheme }: { theme: Theme; onSetTheme: (theme: Theme) => void }) {
  const isNight = theme === 'dark';
  return (
    <button
      type="button"
      className="lp-dial"
      aria-label={isNight ? 'Night path. Switch to day' : 'Day path. Switch to night'}
      title={isNight ? 'Switch to day' : 'Switch to night'}
      data-sfx={isNight ? 'toggleOff' : 'toggleOn'}
      onClick={() => onSetTheme(isNight ? 'light' : 'dark')}
    >
      <svg viewBox="0 0 28 28" aria-hidden="true">
        <defs>
          <clipPath id="lp-dial-clip">
            <circle cx="14" cy="14" r="13" />
          </clipPath>
        </defs>
        <g clipPath="url(#lp-dial-clip)">
          <rect className="lp-dial-sky" x="0" y="0" width="28" height="28" />
          <g className="lp-dial-wheel">
            <circle cx="14" cy="9.5" r="4.6" fill="#E8A23C" />
            <g transform="rotate(180 14 20)">
              <circle cx="14" cy="9.5" r="4.4" fill="#ECE4CB" />
              <circle cx="12.4" cy="8.6" r="1" fill="#D4C9A8" />
              <circle cx="15.6" cy="10.8" r="0.7" fill="#D4C9A8" />
            </g>
          </g>
          <path className="lp-dial-ground" d="M0,19 Q7,16.5 14,18.5 T28,17.5 V28 H0 Z" />
        </g>
        <circle cx="14" cy="14" r="13" fill="none" stroke="currentColor" strokeOpacity=".35" strokeWidth="1" />
      </svg>
      <span>{isNight ? 'Night' : 'Day'}</span>
    </button>
  );
}

// ---------- Focus: the lantern you stand under ----------

export type FocusState = 'running' | 'ready' | 'missed' | 'rest' | 'empty';

interface FocusModel {
  state: FocusState;
  task?: Task;
  start: number;
  duration: number;
}

export function readFocus(timed: Task[], nowMinutes: number): FocusModel {
  const start = (t: Task) => toMinutes(t.startTime);
  const current = timed.find(t => !t.completed && start(t) <= nowMinutes && start(t) + taskDuration(t) > nowMinutes);
  if (current) return { state: 'running', task: current, start: start(current), duration: taskDuration(current) };
  const next = timed.find(t => !t.completed && start(t) > nowMinutes);
  if (next) return { state: 'ready', task: next, start: start(next), duration: taskDuration(next) };
  // Nothing left ahead: the latest lantern whose time passed unlit, else the day is done
  const missed = [...timed].reverse().find(t => !t.completed);
  if (missed) return { state: 'missed', task: missed, start: start(missed), duration: taskDuration(missed) };
  return { state: timed.length ? 'rest' : 'empty', start: 0, duration: 30 };
}

const CANDLE_TOP = 98;
const CANDLE_BOTTOM = 156;

export function Waypost({ state, left, bloom }: { state: FocusState; left: number; bloom: boolean }) {
  // The candle burns from full to a stub; a lantern waiting to start shows a fresh one
  const height = state === 'running' ? 8 + (CANDLE_BOTTOM - CANDLE_TOP - 8) * left : CANDLE_BOTTOM - CANDLE_TOP;
  const y = CANDLE_BOTTOM - height;
  const lit = state === 'rest';
  const wayState = bloom ? 'lit' : lit ? 'rest' : state === 'running' ? 'running' : 'ready';
  return (
    <svg className={`lp-waypost ${bloom ? 'is-bloom' : ''}`} data-state={wayState} viewBox="0 0 150 330" aria-hidden="true">
      <defs>
        <radialGradient id="lp-gA" cx=".5" cy=".5" r=".5">
          <stop offset="0" stopColor="#FFCC72" stopOpacity=".9" />
          <stop offset=".5" stopColor="#FFB24A" stopOpacity=".32" />
          <stop offset="1" stopColor="#FFB24A" stopOpacity="0" />
        </radialGradient>
        <radialGradient id="lp-gJ" cx=".5" cy=".5" r=".5">
          <stop offset="0" stopColor="#B8F5D9" stopOpacity=".9" />
          <stop offset=".5" stopColor="#7BDDB2" stopOpacity=".3" />
          <stop offset="1" stopColor="#7BDDB2" stopOpacity="0" />
        </radialGradient>
        <radialGradient id="lp-gHA" cx=".5" cy=".5" r=".5">
          <stop offset="0" stopColor="#FFC066" stopOpacity=".55" />
          <stop offset=".4" stopColor="#F7A846" stopOpacity=".18" />
          <stop offset="1" stopColor="#F7A846" stopOpacity="0" />
        </radialGradient>
        <radialGradient id="lp-gHJ" cx=".5" cy=".5" r=".5">
          <stop offset="0" stopColor="#A6F0CF" stopOpacity=".5" />
          <stop offset=".4" stopColor="#7BDDB2" stopOpacity=".16" />
          <stop offset="1" stopColor="#7BDDB2" stopOpacity="0" />
        </radialGradient>
        <clipPath id="lp-glass-clip">
          <path d="M37,73 L87,73 L83,160 L41,160 Z" />
        </clipPath>
      </defs>
      <circle className="lp-orb-sun" cx="62" cy="116" r="54" />
      <g className="lp-orb-moon">
        <circle cx="62" cy="112" r="38" />
        <circle className="lp-crater" cx="50" cy="102" r="6" />
        <circle className="lp-crater" cx="74" cy="120" r="4.5" />
        <circle className="lp-crater" cx="66" cy="96" r="3" />
      </g>
      <circle className="lp-bighalo" cx="62" cy="118" r="120" fill="url(#lp-gHA)" />
      <circle className="lp-bighalo-j" cx="62" cy="118" r="120" fill="url(#lp-gHJ)" />
      <path className="lp-iron-s" d="M127,18 V330" strokeWidth="6" />
      <circle className="lp-iron" cx="127" cy="13" r="4.5" />
      <path className="lp-iron-s" d="M130,27 H54" strokeWidth="4" strokeLinecap="round" />
      <path className="lp-iron-s" d="M127,58 C112,56 98,46 94,28" strokeWidth="2.4" />
      <path className="lp-iron-s" d="M54,27 c-4,0 -5,-5 -1,-6" strokeWidth="2.4" strokeLinecap="round" />
      <g className="lp-swing">
        <path className="lp-iron-s" d="M62,27 V40" strokeWidth="2" />
        <circle className="lp-iron-s" cx="62" cy="44.5" r="4.6" strokeWidth="2.4" />
        <path className="lp-iron" d="M40,66 L62,50 L84,66 Z" />
        <rect className="lp-iron" x="33" y="65" width="58" height="8" rx="2" />
        <path className="lp-glass" d="M37,73 L87,73 L83,160 L41,160 Z" />
        <g clipPath="url(#lp-glass-clip)">
          <ellipse className="lp-bigglow" cx="62" cy="116" rx="44" ry="60" fill="url(#lp-gA)" />
          <ellipse className="lp-bigglow-j" cx="62" cy="116" rx="46" ry="62" fill="url(#lp-gJ)" />
          <g className="lp-candle">
            <rect className="lp-wax" x="53" y={y} width="18" height={height} rx="3" />
            <rect className="lp-wax-s" x="65" y={y} width="6" height={height} rx="2" />
          </g>
          <g className="lp-flame-wrap" transform={`translate(0,${y})`}>
            <path d="M62,0 V-5" stroke="#3A2A18" strokeWidth="1.4" strokeLinecap="round" />
            <g className="lp-bf">
              <path className="lp-bf-o" d="M62,-26 C67,-19 70,-12 69,-7 C68,-2 65,0 62,0 C59,0 56,-2 55,-7 C54,-12 57,-19 62,-26 Z" />
              <path className="lp-bf-c" d="M62,-15 C64.6,-11 65.4,-8 64.8,-5 C64.3,-2.6 63.2,-1.6 62,-1.6 C60.8,-1.6 59.7,-2.6 59.2,-5 C58.6,-8 59.4,-11 62,-15 Z" />
            </g>
            <path className="lp-smoke" d="M62,-6 c-3,-4 3,-7 0,-11 c-2,-3 2,-5 0,-8" />
          </g>
          <circle className="lp-big-ring" cx="62" cy="112" r="20" />
        </g>
        <path className="lp-iron-s" d="M47,73 L49.5,160 M77,73 L74.5,160" strokeWidth="1.4" opacity=".55" />
        {/* Etched marks every sixth of the burn */}
        {[1, 2, 3, 4, 5].map(k => {
          const ty = CANDLE_TOP + ((CANDLE_BOTTOM - CANDLE_TOP) * k) / 6;
          return <line key={k} className="lp-tick" x1="88" x2={k === 3 ? 95 : 92} y1={ty} y2={ty} />;
        })}
        <path className="lp-iron" d="M37,159 L87,159 L80,172 L44,172 Z" />
        <rect className="lp-iron" x="49" y="171" width="26" height="5" rx="1.5" />
      </g>
    </svg>
  );
}

export function LanternFocus({ timed, today }: { timed: Task[]; today: string }) {
  const { openTask } = useTaskSelection();
  const nowMs = useSecondClock(true);
  const nowMinutes = nowMs / 60000;
  const focus = readFocus(timed, nowMinutes);
  const [bloom, setBloom] = useState(false);
  const bloomTimer = useRef<number>(0);
  useEffect(() => () => window.clearTimeout(bloomTimer.current), []);

  const end = focus.start + focus.duration;
  const leftMs = Math.max(0, (end - nowMinutes) * 60000);
  const leftFraction = focus.state === 'running' ? Math.min(1, leftMs / (focus.duration * 60000)) : 1;
  const secondsLeft = Math.ceil(leftMs / 1000);
  const mmss = `${Math.floor(secondsLeft / 60)}:${String(secondsLeft % 60).padStart(2, '0')}`;

  const markDone = (task: Task) => {
    window.clearTimeout(bloomTimer.current);
    setBloom(true);
    bloomTimer.current = window.setTimeout(() => setBloom(false), 1250);
    setTaskCompleted(task, true);
  };

  let copy: ReactNode;
  if (focus.task) {
    const task = focus.task;
    const window_ = formatTimeRangeDisplay(task.startTime, task.endTime);
    copy = (
      <>
        <h2 className="lp-focus-title" id="lp-focus-title">{task.text}</h2>
        <p className="lp-window">
          <Clock3 size={14} strokeWidth={2} aria-hidden="true" />
          <span>{window_}</span>
        </p>
        {focus.state === 'running' ? (
          <p className="lp-clock" aria-label={`${minutesLabel(leftMs / 60000)} left`}>
            <span className="lp-mmss">{mmss}</span>
            <span className="lp-unit">
              left
              <br />
              of {minutesLabel(focus.duration)}
            </span>
          </p>
        ) : focus.state === 'missed' ? (
          <p className="lp-clock is-waiting">
            <span className="lp-unit">
              Its time has passed,
              <br />
              <b>still unlit</b>
            </span>
          </p>
        ) : (
          <p className="lp-clock is-waiting">
            <span className="lp-unit">
              Next on the path
              <br />
              starts in <b>{minutesLabel(focus.start - nowMinutes)}</b>
            </span>
          </p>
        )}
      </>
    );
  } else if (focus.state === 'rest') {
    copy = (
      <>
        <h2 className="lp-focus-title" id="lp-focus-title">Every lantern on today&rsquo;s path is lit</h2>
        <p className="lp-window">Rest, or place one more below.</p>
      </>
    );
  } else {
    copy = (
      <>
        <h2 className="lp-focus-title" id="lp-focus-title">No lanterns on today&rsquo;s path yet</h2>
        <p className="lp-window">Place one below, like &ldquo;Gym at 6pm&rdquo;.</p>
      </>
    );
  }

  return (
    <section className="lp-focus" aria-labelledby="lp-focus-title" data-today={today}>
      <Waypost state={focus.state} left={leftFraction} bloom={bloom} />
      <div className="lp-focus-copy" key={focus.task?.id ?? focus.state}>
        {copy}
      </div>
      {focus.task && (
        <div className="lp-focus-actions">
          <button type="button" className="lp-btn lp-btn-amber" data-sfx="none" onClick={() => markDone(focus.task!)}>
            <Check size={19} strokeWidth={2.2} aria-hidden="true" />
            Mark done
          </button>
          <button type="button" className="lp-btn lp-btn-chip" data-sfx="open" onClick={() => openTask(focus.task!.id)}>
            Details
          </button>
        </div>
      )}
    </section>
  );
}

// ---------- The path ----------

// The path is drawn in "units" and scaled to pixels: 1 unit = 1px on the phone, more on the desktop,
// where the road, its lanterns and the traveller are the whole scene.
// Wide (the desktop's larger path): a calmer curve, hours just under the kerb, names on one level line,
// and only as much ground as the names need (a second row of names when lanterns stand close).
const WIDE_SCALE = 1.3;
const LABEL_LINE = 190.6;
const LABEL_H = 37;
const ROW2_DROP = 38;
function pathGeometry(s: number, twoRows = true) {
  const wide = s >= WIDE_SCALE;
  const amp = wide ? 0.45 : 1;
  const pathY = (x: number) => s * (150 + amp * (9 * Math.sin(x / (190 * s) + 0.6) + 5 * Math.sin(x / (71 * s) + 2.1)));
  const hillY = (x: number) => pathY(x) - s * (17 + 2.2 * Math.sin(x / (23 * s)));
  // A line that follows the road, dy units below its centre line
  const line = (x0: number, x1: number, dy = 0, step = 6) => {
    const o = dy * s;
    let d = `M${x0.toFixed(1)},${(pathY(x0) + o).toFixed(1)}`;
    for (let x = x0 + step; x < x1; x += step) d += ` L${x.toFixed(1)},${(pathY(x) + o).toFixed(1)}`;
    return `${d} L${x1.toFixed(1)},${(pathY(x1) + o).toFixed(1)}`;
  };
  const ph = Math.round((wide ? LABEL_LINE + LABEL_H + (twoRows ? ROW2_DROP : 0) + 4 : 262) * s);
  return { s, wide, px: 140 * s, lp: 70 * s, rp: 190 * s, ph, ry: Math.round(ph - 10 * s), pathY, hillY, line };
}
type PathGeometry = ReturnType<typeof pathGeometry>;

// The road, in units from its centre line: the far edge, the near kerb and the rows of cobbles between
// The road, in units from its centre line: a cobbled top you walk on (far edge to SURFACE), then the
// kerb's cap and its front face down to NEAR. Further rows are flatter and narrower, so the top recedes.
const ROAD_FAR = -10;
const SURFACE = 12.2;
const KERB_FACE = 14.6;
const ROAD_NEAR = 22.6;
const COBBLE_ROWS = (() => {
  const rows: { y: number; h: number; w: number }[] = [];
  let y = -9.7;
  for (const h of [1.7, 2.1, 2.6, 3.1, 3.7, 4.4, 5]) {
    rows.push({ y, h, w: h * 3.3 });
    y += h + 0.35;
  }
  return rows;
})();

const roundRect = (x: number, y: number, w: number, h: number) => {
  const r = Math.min(w, h) * 0.38;
  const f = (n: number) => n.toFixed(1);
  return `M${f(x + r)},${f(y)} h${f(w - 2 * r)} q${f(r)},0 ${f(r)},${f(r)} v${f(h - 2 * r)} q0,${f(r)} ${f(-r)},${f(r)} h${f(-(w - 2 * r))} q${f(-r)},0 ${f(-r)},${f(-r)} v${f(-(h - 2 * r))} q0,${f(-r)} ${f(r)},${f(-r)} Z`;
};

// A dressed cobble: flat-topped, a little uneven at each corner, never a perfect pill
const pebble = (x: number, y: number, w: number, h: number, r: () => number) => {
  const f = (n: number) => n.toFixed(1);
  const i1 = h * (0.25 + r() * 0.3);
  const i2 = h * (0.25 + r() * 0.3);
  const i3 = h * (0.3 + r() * 0.35);
  const i4 = h * (0.3 + r() * 0.35);
  const m = h * (0.4 + r() * 0.2);
  return `M${f(x + i1)},${f(y)} L${f(x + w - i2)},${f(y + (r() - 0.5) * h * 0.12)} Q${f(x + w)},${f(y)} ${f(x + w)},${f(y + m)} Q${f(x + w)},${f(y + h)} ${f(x + w - i3)},${f(y + h)} L${f(x + i4)},${f(y + h)} Q${f(x)},${f(y + h)} ${f(x)},${f(y + m)} Q${f(x)},${f(y)} ${f(x + i1)},${f(y)} Z`;
};

const tuft = (x: number, y: number, h: number, s: number, r: () => number) => {
  let d = '';
  const blades = 3 + Math.floor(r() * 3);
  for (let i = 0; i < blades; i++) {
    const bx = x + (i - blades / 2) * 1.5 * s;
    const lean = (r() - 0.5) * 5 * s;
    const bh = h * (0.6 + r() * 0.4);
    d += ` M${(bx - 0.9 * s).toFixed(1)},${y.toFixed(1)} Q${(bx + lean * 0.3).toFixed(1)},${(y - bh * 0.6).toFixed(1)} ${(bx + lean).toFixed(1)},${(y - bh).toFixed(1)} Q${(bx + lean * 0.2 + 0.4 * s).toFixed(1)},${(y - bh * 0.5).toFixed(1)} ${(bx + 0.9 * s).toFixed(1)},${y.toFixed(1)} Z`;
  }
  return d;
};

// Cobbles, kerb stones and grass, drawn once per width: a few long paths, not thousands of nodes
function buildRoad(g: PathGeometry, width: number) {
  const { s, pathY } = g;
  const r = seeded(4242);
  const cob = ['', '', '', '', '', ''];
  let hi = '';
  let lo = '';
  COBBLE_ROWS.forEach((row, ri) => {
    let x = -r() * row.w * s;
    while (x < width) {
      const w = row.w * s * (0.55 + r() * 0.95);
      const h = row.h * s * (0.8 + r() * 0.2);
      const y = pathY(x + w / 2) + (row.y + (r() - 0.5) * row.h * 0.18) * s;
      // A few stones are worn darker or split in two
      const roll = r();
      const tone = roll < 0.07 ? 4 : roll < 0.12 ? 5 : Math.floor(r() * 4);
      if (w > row.w * s * 1.1 && r() < 0.18) {
        const cut = w * (0.35 + r() * 0.3);
        cob[tone] += pebble(x, y, cut - 0.3 * s, h, r) + pebble(x + cut + 0.3 * s, y, w - cut - 0.3 * s, h, r);
      } else cob[tone] += pebble(x, y, w, h, r);
      const inset = Math.min(w, h) * 0.38;
      hi += ` M${(x + inset).toFixed(1)},${(y + 0.7 * s).toFixed(1)} h${(w - 2 * inset).toFixed(1)}`;
      lo += ` M${(x + inset).toFixed(1)},${(y + h - 0.5 * s).toFixed(1)} h${(w - 2 * inset).toFixed(1)}`;
      x += w + (0.22 + r() * 0.5 + ri * 0.05) * s;
    }
  });
  // The kerb's front face: long dressed blocks with a lit top edge
  let kerb = '';
  let kerbHi = '';
  let kerbChip = '';
  for (let x = -r() * 20 * s; x < width; ) {
    const w = 26 * s * (0.45 + r() * 1.1);
    const y = pathY(x + w / 2) + (KERB_FACE + 0.3) * s;
    kerb += roundRect(x, y, w, (ROAD_NEAR - KERB_FACE - 0.6) * s);
    kerbHi += ` M${(x + 1.4 * s).toFixed(1)},${(y + 0.7 * s).toFixed(1)} h${(w - 2.8 * s).toFixed(1)}`;
    // Now and then a chipped corner
    if (r() < 0.3) {
      const cx = x + (r() < 0.5 ? 0 : w - 3 * s);
      kerbChip += ` M${cx.toFixed(1)},${(y - 0.2 * s).toFixed(1)} h${(3 * s).toFixed(1)} l${(-1.2 * s).toFixed(1)},${(2 * s).toFixed(1)} Z`;
    }
    x += w + 0.9 * s;
  }
  let far = '';
  let near = '';
  let rocks = '';
  for (let x = r() * 20 * s; x < width; x += (7 + r() * 26) * s) far += tuft(x, pathY(x) + (ROAD_FAR + 1.2) * s, (3 + r() * 5) * s, s, r);
  for (let x = r() * 20 * s; x < width; x += (9 + r() * 30) * s) near += tuft(x, pathY(x) + (ROAD_NEAR + 1.4) * s, (2.5 + r() * 4) * s, s, r);
  for (let x = r() * 60 * s; x < width; x += (60 + r() * 140) * s) {
    const w = (3 + r() * 4) * s;
    const y = pathY(x) + (ROAD_FAR - 0.5) * s;
    rocks += ` M${(x - w).toFixed(1)},${y.toFixed(1)} Q${(x - w * 0.8).toFixed(1)},${(y - w * 0.9).toFixed(1)} ${x.toFixed(1)},${(y - w * 0.8).toFixed(1)} Q${(x + w * 0.9).toFixed(1)},${(y - w * 0.7).toFixed(1)} ${(x + w).toFixed(1)},${y.toFixed(1)} Z`;
  }
  return { cob, hi, lo, kerb, kerbHi, kerbChip, far, near, rocks };
}

// Shared paints for the lanterns and the traveller; their colours come from the theme's tokens
function PathPaints() {
  return (
    <svg className="lp-paints" width="0" height="0" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id="lpg-metal" x1="0" x2="1" y1="0" y2="0">
          <stop offset="0" className="g-lo" />
          <stop offset=".3" className="g-hi" />
          <stop offset=".56" className="g-mid" />
          <stop offset=".84" className="g-lo" />
          <stop offset="1" className="g-deep" />
        </linearGradient>
        <linearGradient id="lpg-brass" x1="0" x2="1" y1="0" y2="0">
          <stop offset="0" className="g-brass-lo" />
          <stop offset=".34" className="g-brass-hi" />
          <stop offset=".7" className="g-brass" />
          <stop offset="1" className="g-brass-lo" />
        </linearGradient>
        <linearGradient id="lpg-metal-v" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" className="g-hi" />
          <stop offset=".55" className="g-mid" />
          <stop offset="1" className="g-lo" />
        </linearGradient>
        <linearGradient id="lpg-glass" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" className="g-glass-a" />
          <stop offset="1" className="g-glass-b" />
        </linearGradient>
        <radialGradient id="lpg-glow-a" cx=".5" cy=".62" r=".7">
          <stop offset="0" stopColor="#fff6d6" />
          <stop offset=".42" stopColor="#ffcf75" />
          <stop offset="1" stopColor="#e2862c" />
        </radialGradient>
        <radialGradient id="lpg-glow-j" cx=".5" cy=".62" r=".7">
          <stop offset="0" stopColor="#f3fff9" />
          <stop offset=".45" stopColor="#a5ecc9" />
          <stop offset="1" stopColor="#3f9e7a" />
        </radialGradient>
        <linearGradient id="lpg-flame-a" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor="#ffe9a8" />
          <stop offset=".55" stopColor="#f7ab3e" />
          <stop offset="1" stopColor="#d9661c" />
        </linearGradient>
        <linearGradient id="lpg-flame-j" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor="#eafff4" />
          <stop offset=".55" stopColor="#8fe6bf" />
          <stop offset="1" stopColor="#3fae84" />
        </linearGradient>
        <linearGradient id="lpg-wax" x1="0" x2="1" y1="0" y2="0">
          <stop offset="0" stopColor="#d8cbb0" />
          <stop offset=".45" stopColor="#fbf3e2" />
          <stop offset="1" stopColor="#c2b394" />
        </linearGradient>
        <linearGradient id="lpg-cloak" x1="0" x2="1" y1="0" y2="0">
          <stop offset="0" className="g-cloak-lo" />
          <stop offset=".7" className="g-cloak" />
          <stop offset="1" className="g-cloak-hi" />
        </linearGradient>
        <linearGradient id="lpg-hill" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" className="g-hill-top" />
          <stop offset=".45" className="g-hill" />
        </linearGradient>
        <linearGradient id="lpg-coat" x1="0" x2="1" y1="0" y2="0">
          <stop offset="0" className="g-coat-lo" />
          <stop offset=".6" className="g-coat" />
          <stop offset="1" className="g-coat-hi" />
        </linearGradient>
        <radialGradient id="lpg-handglow">
          <stop offset="0" stopColor="#ffd690" stopOpacity=".9" />
          <stop offset=".5" stopColor="#f7a846" stopOpacity=".28" />
          <stop offset="1" stopColor="#f7a846" stopOpacity="0" />
        </radialGradient>
      </defs>
    </svg>
  );
}

// A cast-iron street lantern: plinth, fluted post, scrolled bracket and a three-pane glass head with a candle.
// Drawn at 88 x 184 and shown at 44 x 92 units; the head hangs at x 60, the post stands at x 22.
function StreetLantern() {
  return (
    <svg className="lp-ml" viewBox="0 0 88 184" aria-hidden="true">
      <ellipse className="lp-ml-shadow" cx="25" cy="181.5" rx="17" ry="2.8" />
      {/* Plinth */}
      <path className="lp-ml-metal" d="M10.5,182 V176.4 Q10.5,173.4 13.5,173.4 H30.5 Q33.5,173.4 33.5,176.4 V182 Z" />
      <path className="lp-ml-metal" d="M14,173.4 L15.4,165.2 H28.6 L30,173.4 Z" />
      <rect className="lp-ml-metal" x="12.8" y="161.8" width="18.4" height="3.6" rx="1.3" />
      <path className="lp-ml-gleam" d="M13.6,175 H30.4 M15,163 H29" />
      {/* Post */}
      <path className="lp-ml-metal" d="M18.5,162 L19.7,44 H24.3 L25.5,162 Z" />
      <path className="lp-ml-gleam" d="M21.1,158 L21.6,48" />
      <rect className="lp-ml-metal" x="17.2" y="118" width="9.6" height="3.4" rx="1.2" />
      <rect className="lp-ml-metal" x="18.2" y="78" width="7.6" height="2.8" rx="1" />
      <rect className="lp-ml-metal" x="18.2" y="40.6" width="7.6" height="3.8" rx="1.2" />
      <path className="lp-ml-metal" d="M22,25 L23.7,31.4 Q25.9,33.8 24.7,37 L22,40.8 L19.3,37 Q18.1,33.8 20.3,31.4 Z" />
      <circle className="lp-ml-metal" cx="22" cy="23.2" r="2" />
      {/* Bracket */}
      <path className="lp-ml-arm" d="M22.5,39.2 C33,33.2 47,31.6 60,33.2" />
      <path className="lp-ml-arm is-thin" d="M23.6,54 C25.6,45.4 32.6,39.4 41.6,38.8 C46.6,38.5 48.8,41.8 46.6,44 C44.6,45.8 41.8,44.2 43,42.2" />
      <path className="lp-ml-arm is-thin" d="M60,33.2 V40.4" />
      {/* The head hangs from its ring and is drawn a size up, so the glass reads from across the screen */}
      <g transform="translate(60 40.4) scale(1.24) translate(-60 -40.4)">
      <circle className="lp-ml-ring" cx="60" cy="42.4" r="2.1" />
      {/* Head: cap and roof */}
      <circle className="lp-ml-brass" cx="60" cy="46" r="2" />
      <path className="lp-ml-metal-v" d="M60,47.2 C64.4,49.6 70.4,53 75,57.2 H45 C49.6,53 55.6,49.6 60,47.2 Z" />
      <path className="lp-ml-gleam" d="M51.5,54.6 C54.6,52.2 57.6,50.4 60,49.2" />
      <rect className="lp-ml-brass" x="43.8" y="57" width="32.4" height="3.4" rx="1.5" />
      <rect className="lp-ml-metal" x="46.4" y="60.2" width="27.2" height="2.6" rx=".8" />
      {/* Glass: a wide front pane between two side panes turned away from the light */}
      <path className="lp-ml-glass" d="M47.2,62.8 H72.8 L71.4,90 H48.6 Z" />
      <path className="lp-ml-tint" d="M47.2,62.8 H72.8 L71.4,90 H48.6 Z" />
      <rect className="lp-ml-wax" x="57.5" y="79.6" width="5" height="10.4" rx="1" />
      <path className="lp-ml-wick" d="M60,79.8 V77.6" />
      <g className="lp-ml-flame">
        <path className="fo" d="M60,65.8 C63.6,70.2 64.8,74 64.1,77.1 C63.5,79.8 61.9,81 60,81 C58.1,81 56.5,79.8 55.9,77.1 C55.2,74 56.4,70.2 60,65.8 Z" />
        <path className="fc" d="M60,71.4 C61.5,73.4 62,75.2 61.7,76.8 C61.4,78.2 60.8,78.9 60,78.9 C59.2,78.9 58.6,78.2 58.3,76.8 C58,75.2 58.5,73.4 60,71.4 Z" />
      </g>
      <path className="lp-ml-side" d="M47.2,62.8 H52.6 L53.3,90 H48.6 Z M67.4,62.8 H72.8 L71.4,90 H66.7 Z" />
      <path className="lp-ml-reflect" d="M62.4,64.2 L66.2,64.2 L63.2,89 L59.6,89 Z" />
      <path className="lp-ml-sheen" d="M54.3,64.6 L55.5,64.6 L56.1,87.8 L54.9,87.8 Z M48.9,64.8 L49.6,64.8 L50.5,87.4 L49.8,87.4 Z" />
      <path className="lp-ml-frame" d="M47.2,62.8 H72.8 L71.4,90 H48.6 Z M52.6,62.8 L53.3,90 M67.4,62.8 L66.7,90" />
      {/* Head: base and drip finial */}
      <path className="lp-ml-brass" d="M48,89.6 H72 L71.1,93.6 H48.9 Z" />
      <path className="lp-ml-metal-v" d="M49.4,93.4 H70.6 Q66.2,99.2 61.7,100.8 L60,105 L58.3,100.8 Q53.8,99.2 49.4,93.4 Z" />
      <circle className="lp-ml-burst" cx="60" cy="76" r="18" />
      </g>
    </svg>
  );
}

// You, on the road: a hooded walker in profile, heading on down the day with a pack and a hand lantern
function Walker() {
  return (
    <>
      <ellipse className="lp-tr-shadow" cx="25" cy="77.4" rx="13" ry="2.2" />
      <g className="lp-walker-body">
        <g className="lp-tr-leg is-back">
          <path className="lp-tr-trousers is-far" d="M19.8,48 L12.6,70.6 L17,71.8 L24.8,49.4 Z" />
          <path className="lp-tr-boot is-far" d="M11.8,70 L17.4,71.4 L17.2,74.2 Q21.4,75.4 21.2,77.6 L10.6,76 Z" />
        </g>
        <rect className="lp-tr-roll" x="7.6" y="14.2" width="12.4" height="5.4" rx="2.7" />
        <rect className="lp-tr-pack" x="8.6" y="18.4" width="10.4" height="21" rx="3.8" />
        <path className="lp-tr-strap" d="M11,23 H18.6 M11,32 H18.6" />
        <path className="lp-tr-arm is-far" d="M21.4,19.8 C18.4,24.8 15.6,30 13.4,35.6 L16.4,37 C18.6,31.8 21.4,27 24.6,22.6 Z" />
        <path className="lp-tr-cuff" d="M13.2,35.4 L16.6,37.1 L15.9,38.6 L12.6,37 Z" />
        <circle className="lp-tr-hand is-far" cx="13.6" cy="39" r="1.45" />
        <g className="lp-tr-leg is-front">
          <path className="lp-tr-trousers" d="M23.4,48 L31.4,70.2 L35.8,68.8 L28.6,47.6 Z" />
          <path className="lp-tr-boot" d="M31,69.6 L36.2,68 L37.4,70.8 Q41.6,70.4 42.6,72.6 L32.6,75.8 Z" />
        </g>
        <path className="lp-tr-coat" d="M17.8,17.2 C20.6,15.2 27,15.1 29.6,17.4 C31.6,19.2 32.4,24 32.8,30 L34.4,50.4 C28.2,52.6 20.2,52.6 14.6,50.4 L16.2,30 C16.4,24 16.2,19 17.8,17.2 Z" />
        <path className="lp-tr-shade" d="M17.8,17.2 C16.2,19 16.4,24 16.2,30 L14.6,50.4 C16.6,51.2 18.8,51.7 21,51.9 L20.6,30 C20.6,24.6 20.8,19.6 21.6,16.2 C20.2,16.4 18.8,16.6 17.8,17.2 Z" />
        <path className="lp-tr-belt" d="M15.9,36 C21.4,37.2 27.4,37.2 33.2,36" />
        <path className="lp-tr-fold" d="M21,38.4 L19.8,50.6 M28,38.6 L29.4,50.8 M24.6,22 C25.4,27 25.6,31 25.2,35.4" />
        <path className="lp-tr-hem" d="M14.8,49.2 C20.4,51.4 28.4,51.4 34.2,49.2 L34.4,50.4 C28.2,52.6 20.2,52.6 14.6,50.4 Z" />
        <path className="lp-tr-face" d="M28.2,6.2 C30.8,7.2 31.9,9.6 31.6,11 L33,12.8 L31.4,13.3 C31.4,15 30.4,16.2 28.6,16 C27.6,13 27.4,9.2 28.2,6.2 Z" />
        <path className="lp-tr-hood" d="M25.4,3.6 C29.4,3.6 30.6,5.8 30.2,7.4 C28.6,8 28,10 28.2,12.6 C28.4,15 29.4,16.4 30.6,17.2 C27.4,18.6 22.8,18.6 19.6,17 C18,15.4 17.4,12.8 17.8,10.2 C18.4,6.2 21.4,3.6 25.4,3.6 Z" />
        <path className="lp-tr-hood-hi" d="M21,6.2 C22.6,4.6 25.2,4 27.4,4.6" />
        <path className="lp-tr-hood-in" d="M28.2,7.6 C27.2,10.4 27.2,13.6 28.4,16.4" />
        <path className="lp-scarf" d="M19.6,17.6 C22.6,19.6 27.4,19.6 30.4,17.6 M20,18.6 C15.6,20.2 12,19.2 7.4,21.8" />
        <path className="lp-tr-arm" d="M26.4,19.6 C30.4,23.8 32.6,29.8 34,35.4 L31.4,36.4 C29.8,31.6 27.6,27.2 24.6,23.4 Z" />
        <circle className="lp-tr-hand" cx="33" cy="36.8" r="1.7" />
        <circle className="lp-tr-glow" cx="33.2" cy="44" r="12" />
        <path className="lp-tr-handle" d="M33,38 V40.2" />
        <rect className="lp-tr-cap" x="30.4" y="40" width="5.6" height="1.6" rx=".6" />
        <rect className="lp-tr-lamp" x="30.9" y="41.5" width="4.6" height="5.6" rx="1" />
        <rect className="lp-tr-cap" x="30.6" y="47" width="5.2" height="1.5" rx=".6" />
      </g>
    </>
  );
}

interface PanoramaProps {
  timed: Task[];
  isToday: boolean;
  tasks: Task[];
  // Desktop: how far the day slate reaches over the path from its left edge (px). The traveller stands in
  // the open part, and lanterns and hour labels that slide under the slate fade out.
  cover?: number;
  // Desktop: extra trail before the first hour, so early lanterns can still be walked clear of the slate
  leadIn?: number;
  // Desktop: the mouse wheel and a drag walk the path sideways
  pointerWalk?: boolean;
  // Pixels per unit: 1 on the phone; the desktop draws the road and its lanterns larger
  scale?: number;
  // Desktop: told the path's height, which grows when close lanterns need a second row of names
  onHeight?: (height: number) => void;
  // Desktop: plain ground under the path (px), so the road stands higher on the screen
  groundBelow?: number;
}

// Close lanterns alternate their names between two rows, so neighbours never overlap
function nameRows(timed: Task[]): number[] {
  let prev = -1e9;
  let prevRow = 1;
  return timed.map(t => {
    const m = toMinutes(t.startTime);
    const row = (m - prev) * (140 / 60) < 132 && prevRow === 0 ? 1 : 0;
    prev = m;
    prevRow = row;
    return row;
  });
}

export function LanternPanorama({ timed, isToday, tasks, cover = 0, leadIn = 0, pointerWalk = false, scale = 1, onHeight, groundBelow = 0 }: PanoramaProps) {
  const { openTask } = useTaskSelection();
  const nowMs = useSecondClock(isToday);
  const nowMinutes = nowMs / 60000;
  const focus = isToday ? readFocus(timed, nowMinutes) : null;
  const justLit = useJustLit(tasks);
  const scroller = useRef<HTMLDivElement>(null);
  const layerRefs = useRef<(SVGSVGElement | null)[]>([]);
  const [viewWidth, setViewWidth] = useState(390);
  const [showBack, setShowBack] = useState(false);
  const rows = useMemo(() => nameRows(timed), [timed]);
  const twoRows = rows.includes(1);
  const g = useMemo(() => pathGeometry(scale, twoRows), [scale, twoRows]);
  useLayoutEffect(() => onHeight?.(g.ph), [g.ph, onHeight]);
  const { s, pathY } = g;

  // The range always covers 6 AM to 11 PM and stretches for anything outside it
  const { h0, h1, width } = useMemo(() => {
    const starts = timed.map(t => toMinutes(t.startTime));
    const ends = timed.map(t => toMinutes(t.startTime) + taskDuration(t));
    const from = Math.min(6, Math.floor(Math.min(6 * 60, ...starts) / 60));
    const to = Math.max(23, Math.ceil(Math.max(23 * 60, ...ends) / 60));
    return { h0: from, h1: to, width: g.lp + leadIn + (to - from) * g.px + g.rp };
  }, [timed, leadIn, g]);
  const xOf = (m: number) => g.lp + leadIn + (m / 60 - h0) * g.px;
  // Where you stand on screen: a little left of the middle of the part of the path you can see
  const standAt = (el: HTMLElement) => cover + (el.clientWidth - cover) * 0.42;

  const travellerX = useMemo(() => {
    if (!isToday) return null;
    if (focus?.state === 'running') {
      const p = Math.min(1, Math.max(0, (nowMinutes - focus.start) / focus.duration));
      return xOf(focus.start) + p * (xOf(focus.start + focus.duration) - xOf(focus.start));
    }
    if (focus?.state === 'ready') return Math.max(xOf(nowMinutes), xOf(focus.start) - 120 * s);
    return xOf(Math.min(Math.max(nowMinutes, h0 * 60), h1 * 60));
  }, [isToday, focus?.state, focus?.start, focus?.duration, Math.floor(nowMinutes / 0.25), h0, h1, leadIn, g]);

  // The far ridges are drawn in units and scaled by their viewBox, so they keep their shape at any size
  const layers = useMemo(() => {
    const spec = [
      { f: 0.12, cls: 'r1', base: 92, amp: 34, seed: 1.1, freq: 0.7, trees: 0 },
      { f: 0.3, cls: 'r2', base: 140, amp: 26, seed: 2.6, freq: 1, trees: 0.5 },
      { f: 0.58, cls: 'r3', base: 180, amp: 18, seed: 3.9, freq: 1.4, trees: 1 },
      // The near wood, just behind the lanterns
      { f: 0.8, cls: 'r4', base: 200, amp: 8, seed: 5.3, freq: 1.8, trees: 2 }
    ];
    return spec.map(layer => {
      const w = Math.ceil(viewWidth + (width - viewWidth) * layer.f + 80);
      const uw = Math.ceil(w / s);
      let d = ridgePath(uw, 362, layer.base, layer.amp, layer.seed, layer.freq);
      let lit = '';
      if (layer.trees) {
        const r = seeded(Math.floor(layer.seed * 100));
        for (let x = 30 + r() * 60; x < uw; x += (layer.trees === 2 ? 14 : layer.trees === 1 ? 46 : 80) + r() * (layer.trees === 2 ? 70 : 150)) {
          const y = ridgeYAt(x, layer.base, layer.amp, layer.seed, layer.freq) + 4;
          const h = (layer.trees === 2 ? 30 : layer.trees === 1 ? 26 : 16) + r() * (layer.trees === 2 ? 34 : layer.trees === 1 ? 22 : 12);
          if (layer.trees >= 1) {
            // The nearer woods: tiered pines of varied girth, a trunk on the nearest row
            const a = pine(x, y, h, h * (0.36 + r() * 0.16), layer.trees === 2);
            d += a.d;
            lit += a.lit;
            if (r() > 0.55) {
              const b = pine(x + h * 0.34, y + 2, h * 0.7, h * 0.3, layer.trees === 2);
              d += b.d;
              lit += b.lit;
            }
          } else {
            d += ` ${treePath(x, y, h, h * 0.42)}`;
            if (r() > 0.55) d += ` ${treePath(x + h * 0.32, y + 2, h * 0.7, h * 0.32)}`;
          }
        }
      }
      return { ...layer, w, uw, d, lit };
    });
  }, [viewWidth, width, s]);

  const road = useMemo(() => buildRoad(g, width), [g, width]);

  const fireflies = useMemo(() => {
    const r = seeded(99);
    return Array.from({ length: 7 }, () => ({
      left: r() * 100,
      top: (150 + r() * 90) * s,
      fx: (r() - 0.5) * 40 * s,
      fy: (r() - 0.5) * 30 * s,
      d: 3 + r() * 4
    }));
  }, [s]);

  const parallax = () => {
    const el = scroller.current;
    if (!el) return;
    const sl = el.scrollLeft;
    layers.forEach((layer, i) => {
      const node = layerRefs.current[i];
      if (node) node.style.transform = `translate3d(${(-sl * layer.f).toFixed(1)}px,0,0)`;
    });
    if (travellerX !== null) setShowBack(travellerX < sl + cover + 20 || travellerX > sl + el.clientWidth - 20);
    // A lantern and its name fade out as they near a screen edge, so no name is ever cut in half
    const fade = 48;
    const leftEdge = cover > 0 ? cover : 0;
    el.querySelectorAll<SVGTextElement>('.lp-ruler').forEach(node => {
      const cx = Number(node.dataset.x) - sl;
      const o = Math.max(0, Math.min(1, (cx - 18 - leftEdge) / 24, (el.clientWidth - cx - 18) / 24));
      node.style.opacity = o < 1 ? o.toFixed(2) : '';
    });
    el.querySelectorAll<HTMLElement>('.lp-stop').forEach(node => {
      const cx = Number(node.dataset.x) - sl;
      const half = 62 * s;
      const o = Math.max(0, Math.min(1, (cx - half - leftEdge) / fade + 0.25, (el.clientWidth - cx - half) / fade + 0.25));
      node.style.opacity = o < 1 ? o.toFixed(2) : '';
    });
    // Under the desktop slate: a lantern, label or hour hides as soon as its left side reaches the slate,
    // so nothing peeks out of the slate's edge or shows half its name
    if (cover > 0 || el.querySelector('.is-covered')) {
      const edge = cover > 0 ? sl + cover : -Infinity;
      el.querySelectorAll<HTMLElement | SVGElement>('[data-x]').forEach(node => {
        // A lantern's glow and pool of light go with it
        const halfWidth = (node.matches('.lp-stop, .lp-halo, .lp-pool') ? 68 : node.classList.contains('lp-traveller') ? 22 : 16) * s;
        node.classList.toggle('is-covered', Number(node.dataset.x) - halfWidth < edge);
      });
    }
  };

  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const measure = () => setViewWidth(el.clientWidth || 390);
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, []);

  // Arrive where you stand (or at the first lantern on another day)
  const anchor = travellerX ?? (timed.length ? xOf(toMinutes(timed[0].startTime)) : xOf(9 * 60));
  const anchorKey = `${isToday}-${timed[0]?.date ?? ''}`;
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    el.scrollLeft = Math.max(0, anchor - standAt(el));
    parallax();
  }, [anchorKey, viewWidth, cover, leadIn, s]);

  // Layout effect, so lanterns under the desktop slate are hidden before the frame paints
  useLayoutEffect(parallax);

  // Desktop: the wheel walks the path sideways and a mouse drag pulls it along
  useEffect(() => {
    const el = scroller.current;
    if (!pointerWalk || !el) return;
    let drag: { x: number; left: number; moved: boolean } | null = null;
    const onWheel = (e: WheelEvent) => {
      if (Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
      e.preventDefault();
      el.scrollLeft += e.deltaY;
    };
    const onDown = (e: PointerEvent) => {
      if (e.pointerType === 'mouse' && e.button === 0) drag = { x: e.clientX, left: el.scrollLeft, moved: false };
    };
    const onMove = (e: PointerEvent) => {
      if (!drag) return;
      const dx = e.clientX - drag.x;
      if (!drag.moved && Math.abs(dx) > 5) {
        drag.moved = true;
        el.classList.add('is-dragging');
      }
      if (drag.moved) el.scrollLeft = drag.left - dx;
    };
    // The click that ends a drag lands on the scroller, not on a lantern; the class lifts right after
    const onUp = () => {
      if (drag?.moved) window.setTimeout(() => el.classList.remove('is-dragging'), 0);
      drag = null;
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    el.addEventListener('pointerdown', onDown);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      el.removeEventListener('wheel', onWheel);
      el.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [pointerWalk]);

  // When the focus moves on (Mark done), the path follows the traveller to the next lantern
  const focusId = focus?.task?.id ?? focus?.state ?? '';
  const lastFocus = useRef(focusId);
  useEffect(() => {
    if (lastFocus.current === focusId) return;
    lastFocus.current = focusId;
    const el = scroller.current;
    if (!el || travellerX === null) return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    el.scrollTo({ left: Math.max(0, travellerX - standAt(el)), behavior: reduce ? 'auto' : 'smooth' });
  }, [focusId, travellerX]);

  const backToYou = () => {
    const el = scroller.current;
    if (!el || travellerX === null) return;
    el.scrollTo({ left: Math.max(0, travellerX - standAt(el)), behavior: 'smooth' });
  };

  const { hill, roadBed, kerbCap, kerbFace } = useMemo(() => {
    let h = `M0,${g.ph} L0,${g.hillY(0).toFixed(1)}`;
    for (let x = 6; x <= width; x += 6) h += ` L${x},${g.hillY(x).toFixed(1)}`;
    h += ` L${width},${g.ph} Z`;
    // The road bed: along the far edge, then back along the near kerb
    let b = `M0,${(pathY(0) + ROAD_FAR * s).toFixed(1)}`;
    for (let x = 6; x <= width; x += 6) b += ` L${x},${(pathY(x) + ROAD_FAR * s).toFixed(1)}`;
    for (let x = width; x >= 0; x -= 6) b += ` L${x},${(pathY(x) + SURFACE * s).toFixed(1)}`;
    // A band between two offsets from the centre line
    const band = (top: number, bottom: number) => {
      let d = `M0,${(pathY(0) + top * s).toFixed(1)}`;
      for (let x = 6; x <= width; x += 6) d += ` L${x},${(pathY(x) + top * s).toFixed(1)}`;
      for (let x = width; x >= 0; x -= 6) d += ` L${x},${(pathY(x) + bottom * s).toFixed(1)}`;
      return `${d} Z`;
    };
    return { hill: h, roadBed: `${b} Z`, kerbCap: band(SURFACE - 0.3, KERB_FACE + 0.3), kerbFace: band(KERB_FACE, ROAD_NEAR) };
  }, [g, width]);
  // Progress runs along the top of the kerb: walked, done, the task you are on, the next one
  const kerbLine = (x0: number, x1: number) => g.line(x0, x1, (SURFACE + KERB_FACE) / 2, 4);
  // On the larger desktop path the hours run just under the kerb and every name sits on one level line;
  // the phone's smaller path keeps its ruler along the bottom and names that follow the road
  const kerbHours = g.wide;
  const labelLine = s * LABEL_LINE;
  const row2Drop = ROW2_DROP * s;

  const stateOf = (t: Task) => {
    if (t.completed) return 'is-lit';
    if (focus?.task?.id === t.id) return focus.state === 'running' ? 'is-now' : focus.state === 'missed' ? 'is-missed' : 'is-next';
    return 'is-off';
  };

  const stops = timed.map((t, i) => ({ t, x: xOf(toMinutes(t.startTime)), row: rows[i], st: stateOf(t) }));

  const nowX = isToday ? xOf(nowMinutes) : null;

  return (
    <section className="lp-panorama" aria-label={isToday ? "Today's path" : "This day's path"} style={{ '--s': s, height: g.ph + groundBelow } as CSSProperties}>
      <PathPaints />
      <div className="lp-ridges" aria-hidden="true" style={{ height: g.ph + 58 * s }}>
        {layers.map((layer, i) => (
          <svg key={layer.cls} ref={node => { layerRefs.current[i] = node; }} width={layer.w} height={362 * s} viewBox={`0 0 ${layer.uw} 362`} preserveAspectRatio="none">
            <path className={`lp-${layer.cls}`} d={layer.d} />
            {layer.lit && <path className="lp-tree-lit" d={layer.lit} />}
          </svg>
        ))}
        {fireflies.map((f, i) => (
          <span
            key={i}
            className="lp-fly"
            style={{ left: `${f.left}%`, top: `${f.top}px`, '--fx': `${f.fx}px`, '--fy': `${f.fy}px`, '--d': `${f.d}s` } as CSSProperties}
          />
        ))}
      </div>
      <div className="lp-scroller" ref={scroller} onScroll={parallax} tabIndex={0} aria-label="Scroll sideways to move through the day">
        <div className="lp-track" style={{ width, height: g.ph }}>
          <svg width={width} height={g.ph} viewBox={`0 0 ${width} ${g.ph}`} aria-hidden="true">
            <defs>
              <radialGradient id="lp-pJ">
                <stop offset="0" stopColor="#B8F5D9" stopOpacity=".55" />
                <stop offset=".55" stopColor="#7BDDB2" stopOpacity=".16" />
                <stop offset="1" stopColor="#7BDDB2" stopOpacity="0" />
              </radialGradient>
              <radialGradient id="lp-pA">
                <stop offset="0" stopColor="#FFCC72" stopOpacity=".6" />
                <stop offset=".55" stopColor="#F7A846" stopOpacity=".18" />
                <stop offset="1" stopColor="#F7A846" stopOpacity="0" />
              </radialGradient>
              <clipPath id="lp-walk-clip">
                <rect x="0" y="0" width={travellerX ?? 0} height={g.ph} />
              </clipPath>
            </defs>
            {stops.map(({ t, x, st }) =>
              st === 'is-lit' || st === 'is-now' ? (
                <circle key={`h-${t.id}`} className="lp-halo" cx={x} cy={pathY(x) - 62 * s} r={64 * s} fill={`url(#${st === 'is-lit' ? 'lp-pJ' : 'lp-pA'})`} data-x={x} />
              ) : null
            )}
            <path className="lp-hill" d={hill} />
            <path className="lp-rocks" d={road.rocks} />
            <path className="lp-road-bed" d={roadBed} />
            <path className="lp-cob lp-cob-a" d={road.cob[0]} />
            <path className="lp-cob lp-cob-b" d={road.cob[1]} />
            <path className="lp-cob lp-cob-c" d={road.cob[2]} />
            <path className="lp-cob lp-cob-d" d={road.cob[3]} />
            <path className="lp-cob lp-cob-worn" d={road.cob[4]} />
            <path className="lp-cob lp-cob-moss" d={road.cob[5]} />
            <path className="lp-cob-lo" d={road.lo} />
            <path className="lp-cob-hi" d={road.hi} />
            <path className="lp-road-haze" d={g.line(0, width, -6.5)} style={{ strokeWidth: 8 * s }} />
            <path className="lp-road-sheen" d={g.line(0, width, 3)} style={{ strokeWidth: 12 * s }} />
            <path className="lp-road-edge" d={g.line(0, width, ROAD_FAR + 0.4)} style={{ strokeWidth: 1.6 * s }} />
            <path className="lp-kerb-joint" d={kerbFace} />
            <path className="lp-kerb" d={road.kerb} />
            <path className="lp-kerb-hi" d={road.kerbHi} />
            <path className="lp-kerb-joint" d={road.kerbChip} />
            <path className="lp-kerb-cap" d={kerbCap} />
            <path className="lp-kerb-shadow" d={g.line(0, width, ROAD_NEAR + 0.8)} style={{ strokeWidth: 2.2 * s }} />
            <path className="lp-grass lp-grass-far" d={road.far} />
            <path className="lp-grass lp-grass-near" d={road.near} />
            {travellerX !== null && (
              <g clipPath="url(#lp-walk-clip)">
                <path className="lp-trail-walked" d={kerbLine(0, width)} style={{ strokeWidth: 1.6 * s }} />
              </g>
            )}
            {stops.map(({ t, x, st }) => {
              const x1 = xOf(toMinutes(t.startTime) + taskDuration(t));
              const cls = st === 'is-lit' ? 'lp-seg-done' : st === 'is-now' ? 'lp-seg-now' : st === 'is-next' ? 'lp-seg-next' : '';
              return (
                <g key={`s-${t.id}`}>
                  {cls && <path className={cls} d={kerbLine(x, x1)} style={{ strokeWidth: (st === 'is-next' ? 1.6 : 2.6) * s }} />}
                  {(st === 'is-lit' || st === 'is-now') && (
                    <ellipse className="lp-pool" cx={x} cy={pathY(x) + 5 * s} rx={78 * s} ry={17 * s} fill={`url(#${st === 'is-lit' ? 'lp-pJ' : 'lp-pA'})`} data-x={x} />
                  )}
                </g>
              );
            })}
            {Array.from({ length: h1 - h0 + 1 }, (_, i) => {
              const h = h0 + i;
              const x = xOf(h * 60);
              const label = kerbHours
                ? h === 12 ? 'NOON' : h % 24 === 0 ? 'MIDNIGHT' : `${h % 12} ${h % 24 < 12 ? 'AM' : 'PM'}`
                : h === 12 ? 'NOON' : h === 0 || h === 24 ? '12 AM' : h % 6 === 0 ? `${h % 12} ${h < 12 ? 'AM' : 'PM'}` : `${h % 12}`;
              const nearNow = nowX !== null && Math.abs(x - nowX) < (kerbHours ? 34 : 36) * s;
              if (kerbHours) {
                // A lantern standing on the hour already says it
                if (nearNow || stops.some(stop => Math.abs(stop.x - x) < 24 * s)) return null;
                return (
                  <text key={h} className="lp-ruler is-kerb" x={x} y={pathY(x) + (ROAD_NEAR + 9) * s} textAnchor="middle" data-x={x}>
                    {label}
                  </text>
                );
              }
              return (
                <g key={h}>
                  <line className="lp-ruler-tick" x1={x} y1={pathY(x) + (ROAD_NEAR + 2) * s} x2={x} y2={pathY(x) + (ROAD_NEAR + 6) * s} />
                  {!nearNow && !stops.some(stop => stop.row && Math.abs(stop.x - x) < 64 * s) && (
                    <text className="lp-ruler" x={x} y={g.ry} textAnchor="middle" data-x={x}>
                      {label}
                    </text>
                  )}
                </g>
              );
            })}
            {nowX !== null &&
              (kerbHours ? (
                <g>
                  <path className="lp-now-notch" d={`M${nowX - 4 * s},${pathY(nowX) + (ROAD_NEAR + 3.4) * s} L${nowX + 4 * s},${pathY(nowX) + (ROAD_NEAR + 3.4) * s} L${nowX},${pathY(nowX) + (ROAD_NEAR + 0.8) * s} Z`} data-x={nowX} />
                  <text className="lp-now-txt is-kerb" x={nowX} y={pathY(nowX) + (ROAD_NEAR + 9) * s} textAnchor="middle" data-x={nowX}>
                    {clock12(nowMinutes)}
                  </text>
                </g>
              ) : (
                <g>
                  <path className="lp-now-notch" d={`M${nowX - 4},${g.ry - 14} L${nowX + 4},${g.ry - 14} L${nowX},${g.ry - 19} Z`} data-x={nowX} />
                  <text className="lp-now-txt" x={nowX} y={g.ry} textAnchor="middle" data-x={nowX}>
                    {clock12(nowMinutes)}
                  </text>
                </g>
              ))}
          </svg>

          {stops.map(({ t, x, row, st }) => {
            const start = toMinutes(t.startTime);
            const repeats = Boolean(t.repeat || t.isOccurrence);
            const when = t.endTime ? formatTimeRangeDisplay(t.startTime, t.endTime) : time12(start);
            return (
              <div
                key={t.id}
                className={`lp-stop ${st} ${row ? 'row2' : ''} ${justLit.has(t.id) ? 'igniting' : ''}`}
                style={{ left: x - 62 * s, top: pathY(x) - 109 * s, ...(kerbHours ? { '--label-top': `${(labelLine - (pathY(x) - 109 * s) + (row ? row2Drop : 0)).toFixed(1)}px` } : {}) } as CSSProperties}
                data-id={t.id}
                data-x={x}
              >
                <button
                  type="button"
                  className="lp-stop-lamp"
                  aria-pressed={t.completed}
                  aria-label={`${t.text}, ${when}. ${t.completed ? 'Lit. Put the lantern out' : 'Light the lantern to mark it done'}`}
                  data-sfx="none"
                  onClick={() => setTaskCompleted(t, !t.completed)}
                >
                  <StreetLantern />
                </button>
                <button type="button" className="lp-plabel" data-sfx="open" aria-label={`Open “${t.text}”`} onClick={() => openTask(t.id)}>
                  <span className="lp-plabel-t">
                    {st === 'is-lit' && <Check size={12} strokeWidth={2.6} aria-hidden="true" />}
                    {time12(start)}
                    {st === 'is-now' && ' · now'}
                    {st === 'is-next' && ' · next'}
                    {st === 'is-missed' && ' · unlit'}
                    {repeats && st === 'is-off' && <Repeat2 size={12} strokeWidth={2.2} aria-hidden="true" />}
                  </span>
                  <span className="lp-plabel-n">{t.text}</span>
                </button>
              </div>
            );
          })}

          {travellerX !== null && (
            <svg
              className="lp-traveller"
              viewBox="0 0 48 80"
              aria-hidden="true"
              data-x={travellerX}
              style={{ width: 33 * s, height: 55 * s, transform: `translate(${(travellerX + 2 * s).toFixed(1)}px,${(pathY(travellerX) + 9 * s - 55 * s).toFixed(1)}px)` }}
            >
              <Walker />
            </svg>
          )}
        </div>
      </div>
      {travellerX !== null && (
        <button type="button" className={`lp-backto ${showBack ? 'is-shown' : ''}`} tabIndex={showBack ? 0 : -1} aria-hidden={!showBack} onClick={backToYou}>
          <ArrowRight size={16} strokeWidth={2} aria-hidden="true" />
          Back to you
        </button>
      )}
      {!timed.length && <p className="lp-path-empty">No set times on this day yet.</p>}
    </section>
  );
}

// ---------- The week as cairns ----------

const weekStart = (date: string) => addDays(date, -((parseISODate(date).getDay() + 6) % 7));

export function WeekCairns({ tasks, today, focusDate, onPickDate }: { tasks: Task[]; today: string; focusDate: string; onPickDate: (date: string) => void }) {
  const days = useMemo(() => {
    const start = weekStart(focusDate);
    return Array.from({ length: 7 }, (_, i) => {
      const date = addDays(start, i);
      const dayTasks = tasks.filter(t => t.date === date);
      const done = dayTasks.filter(t => t.completed).length;
      return { date, total: dayTasks.length, done };
    });
  }, [tasks, focusDate]);

  return (
    <div className="lp-week" role="list" aria-label="This week">
      {days.map(({ date, total, done }) => {
        const d = parseISODate(date);
        const stones = Math.min(total, 6);
        const lit = Math.min(done, stones);
        const isFocus = date === focusDate;
        return (
          <div role="listitem" key={date} className="lp-day-cell">
            <button
              type="button"
              className={`lp-day ${date === today ? 'is-today' : ''} ${isFocus ? 'is-focus' : ''}`}
              aria-current={isFocus ? 'date' : undefined}
              aria-label={`${d.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}: ${total ? `${done} of ${total} done` : 'nothing planned'}`}
              data-sfx="select"
              onClick={() => onPickDate(date)}
            >
              <svg viewBox="0 0 40 62" aria-hidden="true">
                {stones === 0 ? (
                  <rect className="lp-st is-ghost" x="9" y="52" width="22" height="6" rx="3" />
                ) : (
                  Array.from({ length: stones }, (_, i) => {
                    const w = Math.max(16, 30 - i * 2.6);
                    return <rect key={i} className={`lp-st ${i < lit ? 'is-lit' : ''}`} x={20 - w / 2} y={52 - i * 8.4} width={w} height="7" rx="3.5" />;
                  })
                )}
              </svg>
              <span className="lp-dl">{d.toLocaleDateString(undefined, { weekday: 'short' })}</span>
              <span className="lp-dn">{d.getDate()}</span>
            </button>
          </div>
        );
      })}
    </div>
  );
}

// ---------- Lists on the ground: the pack and what was left on the trail ----------

export function LampGlyph() {
  return (
    <svg viewBox="0 0 22 34" aria-hidden="true">
      <path className="lp-gl-iron" d="M11 2.2a2 2 0 110 4 2 2 0 010-4zM5.5 10.5L11 6.8l5.5 3.7z" />
      <rect className="lp-gl-iron" x="4" y="10" width="14" height="2.6" rx="1" />
      <path className="lp-gl-glass" d="M5.6 12.6h10.8l-1 13H6.6z" />
      <path className="lp-gl-fl" d="M11 15.2c2 2.6 2.6 4.6 2.2 6.2-.3 1.3-1.1 2-2.2 2s-1.9-.7-2.2-2c-.4-1.6.2-3.6 2.2-6.2z" />
      <path className="lp-gl-iron" d="M5 25.6h12l-1.6 3.4H6.6z" />
    </svg>
  );
}

export function TrailList({ tasks, meta }: { tasks: Task[]; meta: (task: Task) => string }) {
  const { selectedTaskId, openTask } = useTaskSelection();
  const justLit = useJustLit(tasks);
  return (
    <ul className="lp-trail-list">
      {tasks.map(task => (
        <li key={task.id} className={`${task.completed ? 'is-done' : ''} ${selectedTaskId === task.id ? 'is-selected' : ''}`} data-id={task.id}>
          <button
            type="button"
            className={`lp-lampbtn ${justLit.has(task.id) ? 'igniting' : ''}`}
            role="checkbox"
            aria-checked={task.completed}
            aria-label={task.completed ? `Mark “${task.text}” as not done` : `Mark “${task.text}” as done`}
            data-sfx="none"
            onClick={() => setTaskCompleted(task, !task.completed)}
          >
            <LampGlyph />
          </button>
          <button type="button" className="lp-li-txt" data-sfx="open" onClick={() => openTask(task.id)}>
            <span className="lp-li-title">
              {task.text}
              {task.note && <PenLine className="nt-mark" size={13} strokeWidth={2.2} aria-label="Has a note" />}
            </span>
            {meta(task) && <span className="lp-li-meta">{meta(task)}</span>}
          </button>
        </li>
      ))}
    </ul>
  );
}

