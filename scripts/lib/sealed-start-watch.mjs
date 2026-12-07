// Pure check: did an Update sealed prices run start by 07:00 UTC today?
// A queued run has no start time, so it does not count. Yesterday does not count.

export const ISSUE_TITLE = "Update sealed prices did not start by 07:00 UTC";
export const CUTOFF = "07:00:00.000Z";

function utcDay(ms) {
  return new Date(ms).toISOString().slice(0, 10);
}

// True when some run's start instant is on `day` and at or before 07:00:00.000Z.
export function startedBeforeCutoff(runs, day, cutoff = CUTOFF) {
  const list = Array.isArray(runs) ? runs : [];
  const limit = Date.parse(`${day}T${cutoff}`);
  if (!Number.isFinite(limit) || !/^\d{4}-\d{2}-\d{2}$/.test(String(day || ""))) return false;
  for (const run of list) {
    const raw = run && run.run_started_at;
    if (!raw) continue;
    const at = Date.parse(raw);
    if (!Number.isFinite(at)) continue;
    if (utcDay(at) !== day) continue;
    if (at <= limit) return true;
  }
  return false;
}

export function shouldAlarm(runs, day) {
  return !startedBeforeCutoff(runs, day);
}
