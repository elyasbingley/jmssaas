// Day/Week hour-grid maths shared by the desktop and mobile calendars, so a
// booking sits (and drops) at the same time on both. Everything here is in
// local wall-clock minutes from midnight (0-1440), not elapsed time - on a
// daylight-saving changeover day the two differ by an hour, and a booking
// dropped on the 9 AM line has to mean 9 AM.

export const CALENDAR_SNAP_MIN = 15;
const DAY_MIN = 24 * 60;

interface TimedEvent {
  start_at: string;
  end_at: string;
  all_day: boolean;
}

export interface CalendarGridBlock<T> {
  event: T;
  startMin: number;
  endMin: number;
  column: number;
  totalColumns: number;
}

function wallMinutes(d: Date): number {
  return d.getHours() * 60 + d.getMinutes();
}

// Clips every timed (non-all_day) event to this single day and lays
// overlapping ones out in side-by-side columns, greedy-packed (first column
// whose last-placed event has already ended). An overnight event (e.g. "Bed
// 10pm-7am") comes back as a block in BOTH days it touches.
export function layoutCalendarDay<T extends TimedEvent>(day: Date, events: readonly T[]): CalendarGridBlock<T>[] {
  const dayStart = new Date(day.getFullYear(), day.getMonth(), day.getDate());
  const dayEnd = new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1);

  const clipped: CalendarGridBlock<T>[] = [];
  for (const event of events) {
    if (event.all_day) continue;
    const start = new Date(event.start_at);
    const end = new Date(event.end_at);
    if (end <= dayStart || start >= dayEnd) continue;
    const startMin = start < dayStart ? 0 : wallMinutes(start);
    const endMin = end >= dayEnd ? DAY_MIN : wallMinutes(end);
    clipped.push({ event, startMin, endMin: Math.max(endMin, startMin + 15), column: 0, totalColumns: 1 });
  }
  clipped.sort((a, b) => a.startMin - b.startMin || b.endMin - a.endMin);

  let columnEnds: number[] = [];
  let cluster: CalendarGridBlock<T>[] = [];
  let clusterMaxEnd = -Infinity;
  const flushCluster = () => {
    for (const item of cluster) item.totalColumns = columnEnds.length;
    cluster = [];
    columnEnds = [];
    clusterMaxEnd = -Infinity;
  };
  for (const item of clipped) {
    if (item.startMin >= clusterMaxEnd) flushCluster();
    const free = columnEnds.findIndex((end) => end <= item.startMin);
    item.column = free === -1 ? columnEnds.length : free;
    columnEnds[item.column] = item.endMin;
    cluster.push(item);
    clusterMaxEnd = Math.max(clusterMaxEnd, item.endMin);
  }
  flushCluster();
  return clipped;
}

// Where an event lands after being dragged by this many days/minutes: start
// snapped to the quarter hour and kept inside its day, length unchanged.
// Null when that isn't a move. A sideways drag that stays level keeps an
// off-grid start (9:07) rather than quietly rounding it.
export function moveCalendarEvent(
  event: Pick<TimedEvent, "start_at" | "end_at">,
  dayDelta: number,
  minuteDelta: number
): { start_at: string; end_at: string } | null {
  const start = new Date(event.start_at);
  const durationMs = new Date(event.end_at).getTime() - start.getTime();
  const originalMin = wallMinutes(start);
  const level = Math.abs(minuteDelta) < CALENDAR_SNAP_MIN / 2;
  const startMin = level
    ? originalMin
    : Math.max(0, Math.min(DAY_MIN - CALENDAR_SNAP_MIN, Math.round((originalMin + minuteDelta) / CALENDAR_SNAP_MIN) * CALENDAR_SNAP_MIN));
  if (dayDelta === 0 && startMin === originalMin) return null;
  const moved = new Date(start.getFullYear(), start.getMonth(), start.getDate() + dayDelta, 0, startMin);
  return { start_at: moved.toISOString(), end_at: new Date(moved.getTime() + durationMs).toISOString() };
}
