// When the API cannot be asked: "could not ... right now", never "nothing found" and never "available". And how much one server may ask it.
import { after, before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { CAR, DRILL, startFakeApi, startServer } from "./support.mjs";

const DAYS = { startDate: "2031-06-01", endDate: "2031-06-03" };
const CALLS = [
  ["search_rentals", { city: "Iași", ...DAYS }],
  ["search_rentals", { city: "Iași", category: "vehicles", ...DAYS }],
  ["get_popular_rentals", {}],
  ["check_availability", { listingId: CAR.Id, ...DAYS }],
  ["get_categories", {}],
  ["search_suggestions", { query: "comp" }],
];
const saysItCouldNot = (text, what) => {
  assert.match(text, /^Could not /, what);
  assert.match(text, /try again/i, what);
  assert.doesNotMatch(text, /AVAILABLE|No (rental listings|suggestions) (found|matched)/, what);
};

let api;
let server;
before(async () => {
  api = await startFakeApi();
});
after(() => api?.close());
beforeEach(async () => {
  api.mode = "ok";
  api.asked.length = 0;
  server?.stop();
  server = await startServer(api.url);
});
after(() => server?.stop());

for (const mode of [500, 503, 429, "failure"]) {
  test(`the API answers ${mode}: every tool says it could not ask`, async () => {
    api.mode = mode;
    for (const [name, args] of CALLS) saysItCouldNot(await server.tool(name, args), `${name} ${mode}`);
  });
}

test("the API's address does not exist: every tool says it could not ask", async () => {
  const lost = await startServer("http://127.0.0.1:1/api");
  try {
    for (const [name, args] of CALLS) saysItCouldNot(await lost.tool(name, args), name);
  } finally {
    lost.stop();
  }
});

test("the API is silent, or stops in the middle of an answer: every tool gives up after 15 seconds", { timeout: 60_000 }, async () => {
  await Promise.all(["silent", "stuck"].map(async (mode) => {
    const ownApi = await startFakeApi();
    ownApi.mode = mode;
    const own = await startServer(ownApi.url);
    try {
      const from = Date.now();
      const texts = await Promise.all(CALLS.map(([name, args]) => own.tool(name, args)));
      assert.ok(Date.now() - from < 20_000, `${mode}: ${Date.now() - from} ms`);
      texts.forEach((text) => saysItCouldNot(text, mode));
    } finally {
      own.stop();
      ownApi.close();
    }
  }));
});

test("the same search again within a minute is answered from memory, also when both come at once", async () => {
  const search = () => server.tool("search_rentals", { city: "Iași", ...DAYS });
  const [first, second] = await Promise.all([search(), search()]);
  assert.match(first, /1\. /);
  assert.equal(second, first);
  assert.equal(await search(), first);
  assert.equal(api.asked.length, 1);
});

test("a failed answer is not remembered", async () => {
  api.mode = 503;
  saysItCouldNot(await server.tool("search_rentals", { city: "Iași", ...DAYS }));
  api.mode = "ok";
  assert.match(await server.tool("search_rentals", { city: "Iași", ...DAYS }), /1\. /);
});

test("check_availability always asks: a listing can be taken in the meantime", async () => {
  const check = () => server.tool("check_availability", { listingId: DRILL.Id, ...DAYS });
  await check();
  await check();
  assert.equal(api.asked.length, 2);
});

test("at most 60 questions a minute reach the API; above that every tool says it could not ask", async () => {
  const texts = [];
  for (let i = 0; i < 70; i++) texts.push(await server.tool("search_suggestions", { query: `cuvant${i}` }));
  assert.equal(api.asked.length, 60);
  assert.match(texts[59], /^Search suggestions/);
  texts.slice(60).forEach((text) => saysItCouldNot(text));
  for (const [name, args] of CALLS) saysItCouldNot(await server.tool(name, args), name);
});
