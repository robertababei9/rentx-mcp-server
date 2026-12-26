// check_availability answer (20 Nov 2026): the API's Data is "is unavailable" — true means the listing can NOT be booked.
// The tool used to say AVAILABLE whenever Success was true, so a booked listing was reported free.
// Run with `npm test` (builds first, then node's built-in test runner).
import { test } from "node:test";
import assert from "node:assert/strict";
import { availabilityText } from "../dist/availability.js";

const start = "2026-12-01";
const end = "2026-12-04";

test("Data = false (not unavailable) -> AVAILABLE", () => {
  const text = availabilityText({ Success: true, Data: false, Errors: [] }, start, end);
  assert.match(text, /is AVAILABLE from 2026-12-01 to 2026-12-04/);
});

test("Data = true (unavailable, e.g. booked and paid) -> NOT available", () => {
  const text = availabilityText({ Success: true, Data: true, Errors: [] }, start, end);
  assert.match(text, /NOT available/);
  assert.doesNotMatch(text, /is AVAILABLE/);
});

test("API failure (Success = false) -> could not check: the listing may well be free", () => {
  const text = availabilityText({ Success: false, Data: true, Errors: ["the database is busy"] }, start, end);
  assert.match(text, /^Could not check availability\./);
  assert.doesNotMatch(text, /AVAILABLE|NOT available/);
});

test("Success without a Data value is never reported as available", () => {
  assert.match(availabilityText({ Success: true }, start, end), /NOT available/);
  assert.match(availabilityText({ Success: true, Data: null }, start, end), /NOT available/);
});

test("API unreachable / HTTP error (null) -> could not check, as before", () => {
  const text = availabilityText(null, start, end);
  assert.match(text, /^Could not check availability\./);
});
