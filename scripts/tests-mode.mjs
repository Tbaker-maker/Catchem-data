// scripts/tests-mode.mjs
// Prints "full" or "price-only" for the Unit tests step of Update sealed prices.
// Reads EVENT_NAME (github.event_name) and TESTS_MODE_INPUT (inputs.tests_mode).
import { resolveTestsMode } from "./lib/tests-mode.mjs";
console.log(resolveTestsMode(process.env.EVENT_NAME, process.env.TESTS_MODE_INPUT));
