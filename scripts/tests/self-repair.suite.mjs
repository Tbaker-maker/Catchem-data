import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  alreadyRecorded, clipLog, collectBody, fingerprintFor, redactLog, reproduceCommand, shouldCollect,
} from "../lib/self-repair.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../..");

export async function run() {
  let fail = 0;
  const t = (name, cond, detail) => {
    if (cond) console.log(`  ok  ${name}`);
    else { fail += 1; console.error(`  FAIL ${name}${detail ? ` (${detail})` : ""}`); }
  };

  t("red pr-tests on main is collected", shouldCollect({ workflowName: "pr-tests", conclusion: "failure", headBranch: "main" }).collect === true);
  t("red price run on main is collected", shouldCollect({ workflowName: "Update sealed prices", conclusion: "failure", headBranch: "main" }).collect === true);
  t("a timed-out main run is collected", shouldCollect({ workflowName: "pr-tests", conclusion: "timed_out", headBranch: "main" }).collect === true);
  t("a green run is not collected", shouldCollect({ workflowName: "pr-tests", conclusion: "success", headBranch: "main" }).collect === false);
  t("a cancelled run is not collected", shouldCollect({ workflowName: "pr-tests", conclusion: "cancelled", headBranch: "main" }).collect === false);
  t("a red PR branch is not collected", shouldCollect({ workflowName: "pr-tests", conclusion: "failure", headBranch: "ops/foo" }).collect === false);
  t("Watchdog is not collected", shouldCollect({ workflowName: "Watchdog", conclusion: "failure", headBranch: "main" }).collect === false);

  t("pr-tests fingerprint is ci-red:pr-tests", fingerprintFor("pr-tests") === "ci-red:pr-tests");
  t("price run fingerprint is ci-red:update-sealed-prices", fingerprintFor("Update sealed prices") === "ci-red:update-sealed-prices");

  t("pr-tests reproduce command is the full suite", reproduceCommand({ workflowName: "pr-tests" }) === "node scripts/tests/run-tests.mjs");
  t("Pulse failure names the pulse script", reproduceCommand({ workflowName: "Update sealed prices", failedSteps: ["Generate Morning Pulse"] }) === "node scripts/generate-pulse.mjs");

  const dirty = "Authorization: Bearer abc.def-ghi\nTOKEN=supersecret\nghp_abc123XYZ\nok line";
  const clean = redactLog(dirty);
  t("redactLog strips bearer, token, and ghp_ values", !clean.includes("supersecret") && !clean.includes("ghp_abc123XYZ") && !clean.includes("abc.def-ghi") && clean.includes("ok line") && /\[redacted\]/.test(clean));
  t("clipLog truncates a long log", clipLog("n".repeat(9000), 100).includes("...[truncated]") && clipLog("n".repeat(9000), 100).length < 200);

  const body = collectBody({
    workflowName: "pr-tests",
    runId: "12345",
    runUrl: "https://github.com/Tbaker-maker/Catchem-data/actions/runs/12345",
    failedSteps: ["Full test suite"],
    log: "FAIL board suite\nTOKEN=hidden",
    sha: "abc1234",
  });
  t("the body has the four alert lines", /What happened:/.test(body) && /Impact:/.test(body) && /What the system already did:/.test(body) && /Exact ask:/.test(body));
  t("the body includes the reproduce command", body.includes("node scripts/tests/run-tests.mjs"));
  t("the body includes the run url", body.includes("/actions/runs/12345"));
  t("the body does not keep a secret from the log", !body.includes("TOKEN=hidden") && body.includes("[redacted]"));
  t("the body says it did not fix, revert, merge, or start a price run", /did not fix, revert, merge, or start a price run/.test(body));

  t("the same run id is not recorded twice", alreadyRecorded(body, "12345") === true);
  t("a new run id is not treated as already recorded", alreadyRecorded(body, "999") === false);

  const yml = await readFile(join(ROOT, ".github/workflows/self-repair.yml"), "utf8");
  const cli = await readFile(join(ROOT, "scripts/collect-fail-log.mjs"), "utf8");
  t("the workflow listens for pr-tests and the price run", /pr-tests/.test(yml) && /Update sealed prices/.test(yml));
  t("the workflow name is Self-repair collect", /^name:\s*Self-repair collect\s*$/m.test(yml));
  t("the workflow and script never dispatch a price run", !/createWorkflowDispatch|gh workflow run/.test(yml + cli));
  t("the script writes a catchem-alert issue", /applyAlertFromEnv|catchem-alert|fingerprintFor/.test(cli));

  const { applyAlert } = await import("../lib/alert-apply.mjs");
  const calls = [];
  const fake = { list: () => [], run: (a) => { calls.push(a); return "https://github.com/x/y/issues/7"; } };
  await applyAlert({ fingerprint: "ci-red:pr-tests", severity: "P1", happened: "h", impact: "i", alreadyDid: "a", detail: "Reproduce:\nnode x", gh: fake });
  const create = calls.find((a) => a[1] === "create");
  const bodyArg = create ? create[create.indexOf("--body") + 1] : "";
  t("the alert issue body carries the reproduce detail", bodyArg.includes("Reproduce:") && bodyArg.startsWith("What happened: h"));
  t("a new P1 issue gets the catchem-alert label", create && create.includes("catchem-alert"));

  return fail;
}
