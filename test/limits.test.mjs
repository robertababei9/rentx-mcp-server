// When the API cannot be asked: "could not ... right now", never "nothing found" and never "available". And how much one server may ask it.
import { after, before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { connect } from "node:net";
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

for (const mode of [500, 503, 429, "failure", "empty"]) {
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

test("a search by category is two questions, and still gives up after 15 seconds", { timeout: 60_000 }, async () => {
  api.mode = "slow";
  const from = Date.now();
  saysItCouldNot(await server.tool("search_rentals", { city: "Iași", category: "vehicles", ...DAYS }));
  assert.ok(Date.now() - from < 17_000, `${Date.now() - from} ms`);
});

/** Sends a piece of a request and answers what came back until the connection closed. */
const sendRaw = (text, hangUp) => new Promise((resolve) => {
  let back = "";
  const socket = connect(server.port, "127.0.0.1", () => socket.write(text, () => hangUp && setTimeout(() => socket.destroy(), 100)));
  socket.on("data", (data) => (back += data)).on("error", () => {}).on("close", () => resolve(back));
});

test("a caller who hangs up in the middle of a question does not stop the server", async () => {
  await sendRaw("POST /mcp HTTP/1.1\r\nHost: x\r\nContent-Type: application/json\r\nContent-Length: 1000\r\n\r\n{\"json", true);
  await new Promise((resolve) => setTimeout(resolve, 300));
  assert.match(await server.tool("get_categories"), /vehicles/);
});

test("a question larger than 1 MB is refused", async () => {
  const response = await fetch(`http://127.0.0.1:${server.port}/mcp`, { method: "POST", headers: { "Content-Type": "application/json" }, body: `"${"x".repeat(1_100_000)}"` }).catch(() => null);
  assert.ok(!response || response.status === 413, `${response?.status}`);
  assert.match(await server.tool("get_categories"), /vehicles/);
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
