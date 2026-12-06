// Simulated, read-only sample data. No network requests or database access occur here.
const DAY = 24 * 60 * 60 * 1000;
const CHECKS_PER_DAY = 10000;
const DEFINITIONS = [
  ['Website', 1, 'up', 100, 99.99, 99.97, 142],
  ['Booking page', 1, 'up', 100, 99.95, 99.91, 188],
  ['Menu & orders', 2, 'slow', 99.10, 98.70, 99.20, 910],
  ['Checkout', 2, 'up', 100, 99.98, 99.96, 231],
  ['Quote form', 3, 'recovered', 97.80, 99.20, 99.40, 305],
  ['API health', 3, 'up', 100, 100, 99.99, 64],
];
const CLIENT_NAMES = ['Bright Dental', 'Northside Cafe', 'Maple Roofing'];

function failedFor(percent, days) {
  return Math.round((100 - percent) * CHECKS_PER_DAY * days / 100);
}

// Distribute counts so 24-hour, 7-day and 30-day totals agree with the sample percentages.
function makeDays(now, up24, up7, up30) {
  const counts = Array(35).fill(0);
  const windows = [
    [34, 1, failedFor(up24, 1)],
    [28, 6, failedFor(up7, 7) - failedFor(up24, 1)],
    [5, 23, failedFor(up30, 30) - failedFor(up7, 7)],
  ];
  for (const [start, length, total] of windows) {
    for (let i = 0; i < length; i++) {
      counts[start + i] = Math.floor(total / length) + (i < total % length ? 1 : 0);
    }
  }
  return counts.map((failed, index) => ({
    day: new Date(now - (34 - index) * DAY).toISOString().slice(0, 10),
    checks: CHECKS_PER_DAY,
    failed,
  }));
}

export function demoData(now = Date.now()) {
  const clients = CLIENT_NAMES.map((name, index) => ({ id: index + 1, name, slug: name.toLowerCase().replaceAll(' ', '-'), monitor_count: 2 }));
  const monitors = DEFINITIONS.map(([name, clientId, presentation, up24, up7, up30, ms], index) => ({
    id: index + 1, name, client_id: clientId, client_name: CLIENT_NAMES[clientId - 1],
    url: `https://example.com/${index + 1}`, interval_sec: 300, expected_status: 200,
    keyword: null, paused: false, state: 'up', presentation, up24, up7, up30,
    avg24: ms, avg30: ms, checks30: CHECKS_PER_DAY * 30, last_ms: ms,
    last_status: 200, last_error: null, last_checked_at: new Date(now - (index % 3 + 1) * 60000).toISOString(),
    days: makeDays(now, up24, up7, up30),
  }));
  const incident = (monitor, startMinutes, durationMinutes) => ({
    monitor_name: monitor,
    start: new Date(now - startMinutes * 60000).toISOString(),
    end: new Date(now - (startMinutes - durationMinutes) * 60000).toISOString(),
    duration_minutes: durationMinutes,
  });
  const incidents = [incident('Quote form', 180, 19), incident('Menu & orders', 12 * 24 * 60, 17)];
  const alerts = incidents.flatMap((entry, index) => [
    { id: index * 2 + 1, monitor_name: entry.monitor_name, kind: 'down', created_at: entry.start, delivered: true, detail: 'Email sent' },
    { id: index * 2 + 2, monitor_name: entry.monitor_name, kind: 'recovery', created_at: entry.end, delivered: true, detail: 'Email sent' },
  ]).sort((a, b) => b.created_at.localeCompare(a.created_at));
  const days = monitors[0].days.map((day, i) => ({
    day: day.day,
    checks: monitors.reduce((sum, monitor) => sum + monitor.days[i].checks, 0),
    failed: monitors.reduce((sum, monitor) => sum + monitor.days[i].failed, 0),
  }));
  return { clients, monitors, alerts, incidents, history: { days, incidents30: incidents.length } };
}
