// check_availability's answer from the search's card of that one listing: only a card that says it can be booked is reported as available.
// Run with `npm test` (builds first, then node's built-in test runner).
import { test } from "node:test";
import assert from "node:assert/strict";
import { availabilityText } from "../dist/availability.js";

const ID = "00000000-0000-4000-8000-000000000001";
const found = (...cards) => ({ Success: true, Data: { AreaItems: cards, ProximityItems: [] } });
const text = (result, id = ID) => availabilityText(result, id, "2031-12-01", "2031-12-04");

test("the card can be booked -> AVAILABLE, also when it comes in the second list or with an ID in capitals", () => {
  const card = { Id: ID, IsAvailableForRange: true };
  assert.match(text(found(card)), /is AVAILABLE from 2031-12-01 to 2031-12-04/);
  assert.match(text(found(card), ID.toUpperCase()), /is AVAILABLE/);
  assert.match(text({ Success: true, Data: { AreaItems: [], ProximityItems: [card] } }), /is AVAILABLE/);
});

test("the card cannot be booked, or does not say -> NOT available", () => {
  for (const card of [{ Id: ID, IsAvailableForRange: false }, { Id: ID }, { Id: ID, IsAvailableForRange: null }]) {
    assert.match(text(found(card)), /NOT available/);
    assert.doesNotMatch(text(found(card)), /is AVAILABLE/);
  }
});

test("no card, or the card of another listing -> NOT available", () => {
  for (const result of [found(), found({ Id: "00000000-0000-4000-8000-000000000002", IsAvailableForRange: true })]) {
    assert.match(text(result), /NOT available/);
    assert.doesNotMatch(text(result), /is AVAILABLE/);
  }
});

test("the site gave no usable answer -> could not check, open the listing", () => {
  for (const result of [null, { Success: false, Data: null }]) {
    assert.match(text(result), /^Could not check availability/);
    assert.match(text(result), /open the listing/);
    assert.doesNotMatch(text(result), /AVAILABLE|NOT available/);
  }
});
