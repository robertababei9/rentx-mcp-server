// The built server (dist/index.js) as an assistant talks to it, against a small stand-in for the routes of rentx.ro on this PC.
// The stand-in answers in the shapes of the real routes (their names and parameters are case-sensitive, as on the site) and records what it was asked. Nothing here calls the internet.
import { spawn } from "node:child_process";
import http from "node:http";
import { createServer } from "node:net";
import { fileURLToPath } from "node:url";

const ENTRY = process.env.MCP_ENTRY ?? fileURLToPath(new URL("../dist/index.js", import.meta.url));

export const VEHICLES_ID = "00000000-0000-4000-8000-0000000000c1";
export const TOOLS_ID = "00000000-0000-4000-8000-0000000000c2";
const OWNER_ID = "00000000-0000-4000-8000-0000000000aa";

const listing = (n, title, category, price, extra = {}) => ({
  Id: `00000000-0000-4000-8000-00000000000${n}`,
  Title: title,
  Description: null,
  Price: price,
  City: "Iași",
  CategoryName: category,
  ReviewRate: 0,
  NumberOfReviews: 0,
  TotalRents: 0,
  OwnerId: OWNER_ID,
  Owner: "Ana P",
  Coordinates: { Lat: 47.123333, Lng: 27.556667 },
  Car: null,
  ...extra,
});

export const DRILL = listing(1, "Bormașină cu percuție", "tools-equipment", 80);
export const CAR = listing(2, "Dacia Logan 2020", "vehicles", 150, {
  Car: { Make: "Dacia", Model: "Logan", Year: 2020, Seats: 5, FuelType: 1, TransmisionType: 0 },
});
/** Found only by a word of their descriptions ("mai multe", "de"): what a real search is full of. */
export const COMPACTOR = listing(3, "Mai compactor – Iași", "tools-equipment", 120);
const SPEAKERS = Array.from({ length: 12 }, (_, i) => ({ ...listing(4, `Boxă portabilă ${i + 1}`, "events-parties", 40), hidden: "mai multe boxe de petrecere" }));
const CRATES = Array.from({ length: 12 }, (_, i) => ({ ...listing(5, `Ladă de lemn ${i + 1}`, "others", 10), hidden: "bună și pentru capsule" }));
export const ESPRESSO = listing(6, "Espressor cafea", "appliances-electronics", 60);
/** Somebody rents the car on these days (the end day is free again). */
export const CAR_TAKEN = { start: "2031-05-10", end: "2031-05-14" };

const ok = (Data) => ({ Success: true, Data, Errors: [] });

function answer(path, query) {
  const route = path;
  const [start, end] = [query.get("startDate") ?? "0001-01-01", query.get("endDate") ?? "0001-01-01"];
  const carIsTaken = start < CAR_TAKEN.end && end > CAR_TAKEN.start;

  if (route === "/api/categories/getAll") {
    return ok([
      { Id: VEHICLES_ID, Key: "vehicles", Name: "Vehicule", Description: "", Icon: "", Priority: 1, ItemCount: 0, SubCategories: [{ Id: OWNER_ID, CategoryId: VEHICLES_ID, Key: "minibuses", Name: "Microbuze", Icon: "" }] },
      { Id: TOOLS_ID, Key: "tools-equipment", Name: "Unelte & echipamente", Description: "", Icon: "", Priority: 2, ItemCount: 0, SubCategories: [] },
    ]);
  }
  if (route === "/api/bookings/getInAreaByCategory") {
    const inArea = Number(query.get("southLat")) < 47.12 && Number(query.get("northLat")) > 47.13;
    // Any of the words is enough, in the title or in the description, as in the real search; the order is not by how well they match.
    const words = query.get("KeywordSearch")?.toLowerCase().split(" ");
    const ids = query.getAll("ids");
    if (ids.some((id) => !/^[0-9a-f-]{36}$/i.test(id))) return { status: 400, Success: false, Data: null, Errors: ["ids"] };
    const all = words ? [...SPEAKERS, ...CRATES, DRILL, CAR, COMPACTOR, ESPRESSO] : [DRILL, CAR];
    // Without days the API reads the year 0001 and leaves out every listing.
    const found = start < "2000" || !inArea ? [] : all
      .filter((l) => ids.length === 0 || ids.includes(l.Id.toLowerCase()))
      .filter((l) => !query.get("category") || query.get("category") === (l === CAR ? VEHICLES_ID : TOOLS_ID))
      .filter((l) => !words || words.some((word) => `${l.Title} ${l.hidden ?? ""}`.toLowerCase().includes(word)))
      .map((l) => (l === CAR && carIsTaken ? { ...l, IsAvailableForRange: false, UnavailableReason: 2 } : { ...l, IsAvailableForRange: true, UnavailableReason: null }))
      .sort((a, b) => Number(b.IsAvailableForRange) - Number(a.IsAvailableForRange))
      .slice(0, Number(query.get("pageSize") ?? 1000));
    // Two lists: the asked area and what is just outside it
    const near = found.filter((l) => l.Id === COMPACTOR.Id);
    return ok({ AreaItems: found.filter((l) => !near.includes(l)), ProximityItems: near, Pins: [], TotalAreaCount: found.length, TotalProximityCount: 0, Facets: [] });
  }
  if (route === "/api/bookings/getTopBookings") {
    if (query.get("page") !== "1") return undefined;
    const top = [DRILL, CAR].map((l) => ({ BookingId: l.Id, Title: l.Title, Rating: 0, City: l.City, BookingLocation: "Iași, RO", Price: l.Price, NumberOfTrips: 0, NumberOfReviews: 0, OwnerUsername: l.Owner, CategoryName: l.CategoryName }));
    return ok({ Page: 1, PageSize: Number(query.get("pageSize")), TotalCount: 2, TotalPages: 1, Data: top.slice(0, Number(query.get("pageSize"))) });
  }
  if (route === "/api/bookings/getKeywordSuggestions") {
    const word = query.get("q");
    const suggestions = word === "nimic" ? [] : word === "07" ? ["Volvo 07", "0755123456", "0755-123-456"] : Array.from({ length: 296 }, (_, i) => `${word} ${i + 1}`);
    return ok({ Suggestions: suggestions, Query: word, Count: suggestions.length });
  }
  return undefined;
}

/** mode: "ok", a number (that HTTP status), "failure" (200 with Success = false), "empty" (Success without Data), "slow" (10 seconds each), "silent" (never answers), "stuck" (stops in the middle). */
export async function startFakeApi() {
  const fake = { mode: "ok", asked: [], url: "", close: () => server.closeAllConnections() ?? server.close() };
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, "http://localhost");
    fake.asked.push({ method: req.method, route: url.pathname.split("/").pop(), query: url.searchParams, userAgent: req.headers["user-agent"] });
    if (fake.mode === "silent") return;
    if (fake.mode === "stuck") return void res.writeHead(200, { "Content-Type": "application/json" }).write('{"Success":');
    const send = (status, body) => res.writeHead(status, { "Content-Type": "application/json" }).end(JSON.stringify(body));
    if (typeof fake.mode === "number") return send(fake.mode, { Success: false, Data: null, Errors: ["x"] });
    if (fake.mode === "slow") await new Promise((resolve) => setTimeout(resolve, 10_000));
    if (fake.mode === "empty") return send(200, { Success: true, Data: null, Errors: [] });
    if (fake.mode === "failure") return send(200, { Success: false, Data: null, Errors: ["x"] });
    const body = req.method === "GET" ? answer(url.pathname, url.searchParams) : undefined;
    return body ? send(body.status ?? 200, body) : send(404, {});
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  fake.url = `http://127.0.0.1:${server.address().port}/api`;
  return fake;
}

const freePort = () => new Promise((resolve) => {
  const probe = createServer().listen(0, "127.0.0.1", () => {
    const { port } = probe.address();
    probe.close(() => resolve(port));
  });
});

/** Starts the built server against apiUrl. tool(name, args) = one tool call, its text back. */
export async function startServer(apiUrl) {
  const port = await freePort();
  const child = spawn(process.execPath, [ENTRY], { env: { SystemRoot: process.env.SystemRoot, PATH: process.env.PATH, PORT: String(port), RENTX_API_URL: apiUrl }, stdio: "ignore", windowsHide: true });
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 100; i++) {
    if (await fetch(`${base}/health`).then((r) => r.ok, () => false)) break;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return {
    port,
    stop: () => child.kill(),
    async tool(name, args = {}) {
      const response = await fetch(`${base}/mcp`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }),
      });
      const raw = await response.text();
      const message = JSON.parse(raw.startsWith("{") ? raw : raw.split(/\r?\n/).find((l) => l.startsWith("data:")).slice(5));
      if (message.error) return `ERROR ${message.error.message}`;
      return message.result.content.map((c) => c.text).join("\n");
    },
  };
}
