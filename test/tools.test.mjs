// The five tools, called as an assistant calls them, against answers in the real API's shapes (see support.mjs).
import { after, before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { nextDay, today } from "../dist/dates.js";
import { CAR, CAR_TAKEN, COMPACTOR, DRILL, ESPRESSO, VEHICLES_ID, startFakeApi, startServer } from "./support.mjs";

let api;
let server;
before(async () => {
  api = await startFakeApi();
  server = await startServer(api.url);
});
after(() => {
  server?.stop();
  api?.close();
});
beforeEach(() => {
  api.asked.length = 0;
});

const searches = () => api.asked.filter((a) => a.route === "getInAreaByCategory");
const FREE = { startDate: "2031-06-01", endDate: "2031-06-03" };
const TAKEN = { startDate: CAR_TAKEN.start, endDate: CAR_TAKEN.end };

test("search_rentals finds the listings of a city: title, price, city, link", async () => {
  const text = await server.tool("search_rentals", { city: "Iași", ...FREE });
  assert.match(text, /1\. Bormașină cu percuție\n   Price: 80 RON\/day\n   City: Iași/);
  assert.ok(text.includes(`https://rentx.ro/ro/rent/iasi/vehicles/dacia-logan-2020/${CAR.Id}`), text);
  assert.match(text, /Car: Dacia Logan 2020\n   Fuel: Diesel\n   Transmission: Manual\n   Seats: 5/);
});

test("search_rentals sends the days, the area, the word and a page size to the API", async () => {
  const text = await server.tool("search_rentals", { city: "iasi", keyword: "logan", ...FREE });
  assert.match(text, /1\. Dacia Logan 2020/);
  assert.ok(!text.includes(DRILL.Title));
  const { method, query } = searches()[0];
  assert.equal(method, "GET");
  assert.deepEqual([query.get("startDate"), query.get("endDate")], [FREE.startDate, FREE.endDate]);
  assert.equal(query.get("KeywordSearch"), "logan");
  assert.equal(query.get("pageSize"), "50");
});

test("search_rentals puts the titles with most of the asked words first, and shows at most 10", async () => {
  const text = await server.tool("search_rentals", { city: "Iași", keyword: "portabilă compactor iași", ...FREE });
  assert.match(text, /\n1\. Mai compactor – Iași\n/);
  assert.equal(text.match(/^\d+\. /gm).length, 10);
  assert.ok(text.includes(COMPACTOR.Id));
});

test("search_rentals: the small words of a sentence do not decide which title comes first", async () => {
  const text = await server.tool("search_rentals", { city: "Iași", keyword: "espressor de cafea la capsule", ...FREE });
  assert.ok(text.includes(ESPRESSO.Id) && text.includes("\n1. Espressor cafea\n"), text);
});

test("search_rentals does not search for the small words of a sentence", async () => {
  const asked = async (keyword) => {
    api.asked.length = 0;
    await server.tool("search_rentals", { city: "Cluj", keyword, ...FREE });
    return searches()[0].query.get("KeywordSearch");
  };
  assert.equal(await asked("aparat de cafea la capsule"), "aparat cafea capsule");
  assert.equal(await asked("Mai compactor"), "compactor");
  assert.equal(await asked("echipament DJ"), "echipament DJ"); // short, but it says what is meant
  assert.equal(await asked("la"), "la"); // nothing else to search for
  assert.equal(await asked("  "), null);
});

test("search_rentals sends the category's id, not its key", async () => {
  const text = await server.tool("search_rentals", { city: "Iași", category: "vehicles", ...FREE });
  assert.equal(searches()[0]?.query.get("category"), VEHICLES_ID);
  assert.match(text, /1\. Dacia Logan 2020/);
  assert.ok(!text.includes(DRILL.Title));
});

test("search_rentals never searches everything when the category is not on the site", async () => {
  const text = await server.tool("search_rentals", { city: "Iași", category: "medical-equipment", ...FREE });
  assert.equal(searches().length, 0);
  assert.match(text, /medical-equipment/);
  assert.match(text, /get_categories/);
});

test("search_rentals accepts every category of the site", async () => {
  for (const category of ["fashion-clothing", "baby-children", "musical-instruments", "travel-car-accessories", "others"]) {
    assert.doesNotMatch(await server.tool("search_rentals", { city: "Iași", category, ...FREE }), /ERROR|validation/i, category);
  }
});

test("search_rentals leaves out a listing somebody else has on the asked days", async () => {
  const text = await server.tool("search_rentals", { city: "Iași", ...TAKEN });
  assert.ok(text.includes(DRILL.Title), text);
  assert.ok(!text.includes(CAR.Title), text);
});

test("search_rentals says so when everything found is taken on the asked days", async () => {
  const text = await server.tool("search_rentals", { city: "Iași", keyword: "dacia", ...TAKEN });
  assert.match(text, /none .* from 2031-05-10 to 2031-05-14/);
  assert.match(text, /other dates/);
  assert.ok(!text.includes(CAR.Id));
});

test("search_rentals without days still finds listings and says which days it looked at", async () => {
  const text = await server.tool("search_rentals", { city: "Iași", keyword: "logan" });
  const { query } = searches()[0];
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Bucharest" }).format(new Date());
  assert.equal(query.get("startDate"), today);
  assert.ok(query.get("endDate") > today);
  assert.match(text, /1\. Dacia Logan 2020/);
  assert.ok(text.includes(`${today} to ${query.get("endDate")}`), text);
});

test("search_rentals with only a start day looks at that day and marks a taken listing", async () => {
  const text = await server.tool("search_rentals", { city: "Iași", startDate: "2031-05-11" });
  assert.deepEqual([searches()[0].query.get("startDate"), searches()[0].query.get("endDate")], ["2031-05-11", "2031-05-12"]);
  assert.match(text, /2\. Dacia Logan 2020[\s\S]*NOT available from 2031-05-11 to 2031-05-12/);
  assert.equal(text.match(/NOT available/g).length, 1);
});

test("search_rentals: nothing found is a plain sentence", async () => {
  assert.match(await server.tool("search_rentals", { city: "Iași", keyword: "elicopter", ...FREE }), /^No rental listings matched your search near Iași\./);
  for (const city of ["Atlantida", "", " ", "constructor"]) {
    assert.match(await server.tool("search_rentals", { city }), /^City ".*" not found\. Supported cities: București/, city);
  }
});

test("no owner id, coordinates or address in the search", async () => {
  const text = await server.tool("search_rentals", { city: "Iași", ...FREE });
  assert.doesNotMatch(text, /0000000000aa|47\.12|27\.55|Coordinates/);
});

for (const name of ["search_rentals", "check_availability"]) {
  const args = (startDate, endDate) => ({ ...(name === "search_rentals" ? { city: "Iași" } : { listingId: DRILL.Id }), startDate, endDate });
  test(`${name}: days that cannot be rented get a sentence that says what to change, and the API is not asked`, async () => {
    assert.equal(await server.tool(name, args("maine", "poimaine")), "Invalid date format. Please use YYYY-MM-DD.");
    assert.equal(await server.tool(name, args("2031-02-30", "2031-03-02")), "Invalid date format. Please use YYYY-MM-DD.");
    assert.match(await server.tool(name, args("2031-06-05", "2031-06-05")), /end date must be after the start date/i);
    assert.match(await server.tool(name, args("2031-06-05", "2031-06-01")), /end date must be after the start date/i);
    assert.match(await server.tool(name, args("2020-06-01", "2020-06-05")), /in the past\. Today is \d{4}-\d{2}-\d{2}/);
    assert.equal(api.asked.length, 0);
  });
}

test("check_availability: taken days are NOT available, free ones are", async () => {
  assert.match(await server.tool("check_availability", { listingId: CAR.Id, ...TAKEN }), /NOT available/);
  const free = await server.tool("check_availability", { listingId: CAR.Id.toUpperCase(), ...FREE });
  assert.match(free, /is AVAILABLE from 2031-06-01 to 2031-06-03/);
  // The site looks at these only when the listing is booked
  for (const unchecked of [/whole days/, /weekdays and hours the owner keeps closed/, /notice/, /longest rental/, /starts on the last day/]) assert.match(free, unchecked);
});

test("search_rentals with a period says what was not checked; without one it promises nothing", async () => {
  assert.match(await server.tool("search_rentals", { city: "Iași", ...FREE }), /available from 2031-06-01 to 2031-06-03[\s\S]*Checked by whole days[\s\S]*weekdays and hours the owner keeps closed/);
  assert.doesNotMatch(await server.tool("search_rentals", { city: "Iași" }), /Checked by whole days/);
});

test("check_availability asks for that one listing, in the whole country, on those days", async () => {
  await server.tool("check_availability", { listingId: CAR.Id, ...FREE });
  const { query } = searches()[0];
  assert.deepEqual(query.getAll("ids"), [CAR.Id]);
  assert.deepEqual([query.get("startDate"), query.get("endDate")], [FREE.startDate, FREE.endDate]);
  assert.ok(Number(query.get("northLat")) > 48.3 && Number(query.get("southLat")) < 43.6 && Number(query.get("eastLng")) > 29.8 && Number(query.get("westLng")) < 20.2);
});

test("check_availability: a listing the site does not offer (deleted, paused, unknown) is not available", async () => {
  const text = await server.tool("check_availability", { listingId: "00000000-0000-4000-8000-0000000000ff", ...FREE });
  assert.match(text, /no listing with this ID.*NOT available|NOT available.*no listing with this ID/i);
  assert.doesNotMatch(text, /is AVAILABLE/);
});

test("check_availability: something that is no ID is not asked", async () => {
  assert.match(await server.tool("check_availability", { listingId: "not-an-id", ...FREE }), /^"not-an-id" is not a listing ID\./);
  assert.equal(api.asked.length, 0);
});

test("the site is told honestly who asks", async () => {
  await server.tool("search_rentals", { city: "Oradea", ...FREE });
  assert.match(api.asked[0].userAgent, /^RentX-MCP\/\d+\.\d+\.\d+ \(\+https:\/\/rentx\.ro\)$/);
});

test("the site's own routes are asked, also where the old address that never worked is still set", async () => {
  const { siteApi } = await import("../dist/api.js");
  assert.equal(siteApi(undefined), "https://rentx.ro/api");
  assert.equal(siteApi(""), "https://rentx.ro/api");
  assert.equal(siteApi("https://api.rentx.ro/api"), "https://rentx.ro/api");
  assert.equal(siteApi("https://API.rentx.ro/api/"), "https://rentx.ro/api");
  assert.equal(siteApi("http://localhost:3100/api/"), "http://localhost:3100/api");
});

test("get_popular_rentals lists the page's listings", async () => {
  const text = await server.tool("get_popular_rentals", { limit: 1 });
  assert.match(text, /^Top 1 popular rental listing\(s\) on RentX\.ro:\n\n1\. Bormașină cu percuție\n   Price: 80 RON\/day/);
  assert.ok(text.includes(DRILL.Id));
  assert.match(await server.tool("get_popular_rentals", { limit: 1.5 }), /integer/);
});

test("get_categories: names and the keys search_rentals takes, not raw data", async () => {
  const text = await server.tool("get_categories");
  assert.match(text, /1\. Vehicule \(vehicles\): Microbuze/);
  assert.match(text, /2\. Unelte & echipamente \(tools-equipment\)/);
  assert.doesNotMatch(text, /[{}"]|Priority|0000-4000/);
});

test("search_suggestions: the first suggestions, not hundreds", async () => {
  const text = await server.tool("search_suggestions", { query: "comp" });
  assert.match(text, /^Search suggestions for "comp":\n\n1\. comp 1\n2\. comp 2\n/);
  assert.equal(text.match(/^\d+\. /gm).length, 20);
  assert.equal(await server.tool("search_suggestions", { query: "nimic" }), 'No suggestions found for "nimic".');
});

test("search_suggestions never carries a phone number somebody wrote in a description", async () => {
  assert.equal(await server.tool("search_suggestions", { query: "07" }), 'Search suggestions for "07":\n\n1. Volvo 07');
});

test("today is the day in Romania, and the next day passes months, years and the change of the clock", () => {
  assert.equal(today(new Date("2026-12-31T21:59:00Z")), "2026-12-31");
  assert.equal(today(new Date("2026-12-31T22:01:00Z")), "2027-01-01");
  assert.equal(today(new Date("2027-06-30T21:01:00Z")), "2027-07-01");
  assert.deepEqual(["2026-12-31", "2028-02-28", "2027-03-28", "2027-10-31"].map(nextDay), ["2027-01-01", "2028-02-29", "2027-03-29", "2027-11-01"]);
});
