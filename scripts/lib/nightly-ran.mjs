// Did today's scheduled Update sealed prices run succeed by the check time?
// Decision only. The check never dispatches a price run.

export const WORKFLOW_NAME = "Update sealed prices";
export const FINGERPRINT = "nightly-ran:update-sealed-prices";
export const SCHEDULE_HOUR_UTC = 4;
export const CHECK_HOUR_UTC = 13;

export function windowFor(now = new Date()) {
  const t = new Date(now);
  const start = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate(), SCHEDULE_HOUR_UTC, 0, 0));
  if (t.getTime() < start.getTime()) start.setUTCDate(start.getUTCDate() - 1);
  const end = new Date(start.getTime() + 24 * 3600 * 1000);
  return { start, end };
}

export function isScheduled(run) {
  const ev = String(run?.event || "");
  return ev === "schedule";
}

export function inWindow(run, { start, end }) {
  const at = Date.parse(run?.createdAt || run?.created_at || "");
  if (!Number.isFinite(at)) return false;
  return at >= start.getTime() && at < end.getTime();
}

export function decideNightlyRan(runs, now = new Date()) {
  const win = windowFor(now);
  const scheduled = (runs || []).filter((r) => isScheduled(r) && inWindow(r, win));
  const manual = (runs || []).filter((r) => !isScheduled(r) && inWindow(r, win));
  const success = scheduled.find((r) => r.conclusion === "success" || r.status === "completed" && r.conclusion === "success");
  if (success) {
    return {
      ok: true,
      reason: "scheduled-success",
      fingerprint: FINGERPRINT,
      fixed: true,
      run: success,
      window: win,
    };
  }
  const active = scheduled.find((r) => ["in_progress", "queued", "pending", "waiting"].includes(r.status));
  if (active) {
    return {
      ok: false,
      reason: "scheduled-late",
      fingerprint: FINGERPRINT,
      severity: "P2",
      run: active,
      window: win,
      happened: "The scheduled price run is still running after 13:00 UTC.",
      impact: "Today's prices may still land. This check does not start another run.",
      alreadyDid: "Opened or updated this alert. Did not dispatch a price run.",
      ask: "Nothing needed unless it is still running at the next check.",
    };
  }
  const failed = scheduled.find((r) => ["failure", "timed_out", "cancelled"].includes(r.conclusion));
  if (failed) {
    return {
      ok: false,
      reason: "scheduled-failed",
      fingerprint: FINGERPRINT,
      severity: "P1",
      run: failed,
      window: win,
      happened: `The scheduled price run did not succeed (${failed.conclusion}).`,
      impact: "Public data may be last-good from a previous day. This check does not start another run.",
      alreadyDid: "Opened or updated this alert. Did not dispatch a price run.",
      ask: "Nothing needed. The never-block path and the pr-tests rerun should already have kept last-good data and rechecked main.",
    };
  }
  const manualOk = manual.find((r) => r.conclusion === "success");
  return {
    ok: false,
    reason: "scheduled-missing",
    fingerprint: FINGERPRINT,
    severity: "P1",
    run: null,
    manualSuccess: Boolean(manualOk),
    window: win,
    happened: "No scheduled Update sealed prices run was found for today's 04:00 UTC slot.",
    impact: manualOk
      ? "A manual run succeeded in the same window, but the scheduled run itself did not run."
      : "Today's scheduled prices may be missing. Last-good data stays live. This check does not start another run.",
    alreadyDid: "Opened or updated this alert. Did not dispatch a price run.",
    ask: "Nothing needed unless you want a manual run started.",
  };
}

export function shouldDispatch() {
  return false;
}
