#!/usr/bin/env node

import http from "node:http";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { z } from "zod";
import { apiGet, TIME_LIMIT_MS, VERSION } from "./api.js";
import { availabilityText, WHOLE_DAYS_ONLY } from "./availability.js";
import { nextDay, periodProblem, today } from "./dates.js";

// ---------------------------------------------------------------------------
// Romanian cities — top 30 with lat/lng
// ---------------------------------------------------------------------------

interface CityCoords {
  lat: number;
  lng: number;
}

const ROMANIAN_CITIES: Record<string, CityCoords> = {
  bucuresti: { lat: 44.4268, lng: 26.1025 },
  "cluj-napoca": { lat: 46.7712, lng: 23.6236 },
  cluj: { lat: 46.7712, lng: 23.6236 },
  timisoara: { lat: 45.7489, lng: 21.2087 },
  iasi: { lat: 47.1585, lng: 27.6014 },
  constanta: { lat: 44.1598, lng: 28.6348 },
  brasov: { lat: 45.6427, lng: 25.5887 },
  craiova: { lat: 44.3302, lng: 23.7949 },
  oradea: { lat: 47.0458, lng: 21.9189 },
  sibiu: { lat: 45.7983, lng: 24.1256 },
  galati: { lat: 45.4353, lng: 28.008 },
  ploiesti: { lat: 44.9462, lng: 26.0307 },
  arad: { lat: 46.1866, lng: 21.3123 },
  pitesti: { lat: 44.8565, lng: 24.8692 },
  bacau: { lat: 46.567, lng: 26.9146 },
  "targu-mures": { lat: 46.5386, lng: 24.5575 },
  "targu mures": { lat: 46.5386, lng: 24.5575 },
  "baia-mare": { lat: 47.6567, lng: 23.585 },
  "baia mare": { lat: 47.6567, lng: 23.585 },
  buzau: { lat: 45.15, lng: 26.8333 },
  suceava: { lat: 47.6514, lng: 26.2556 },
  "satu-mare": { lat: 47.7833, lng: 22.8833 },
  "satu mare": { lat: 47.7833, lng: 22.8833 },
  botosani: { lat: 47.75, lng: 26.6667 },
  "piatra-neamt": { lat: 46.9275, lng: 26.3719 },
  "piatra neamt": { lat: 46.9275, lng: 26.3719 },
  "alba-iulia": { lat: 46.0667, lng: 23.5833 },
  "alba iulia": { lat: 46.0667, lng: 23.5833 },
  deva: { lat: 45.8833, lng: 22.9 },
  bistrita: { lat: 47.1333, lng: 24.5 },
  braila: { lat: 45.2692, lng: 27.9597 },
  tulcea: { lat: 45.1833, lng: 28.8 },
  "targu-jiu": { lat: 45.0356, lng: 23.2756 },
  "targu jiu": { lat: 45.0356, lng: 23.2756 },
  focsani: { lat: 45.6967, lng: 27.1833 },
  "ramnicu-valcea": { lat: 45.1, lng: 24.3667 },
  "ramnicu valcea": { lat: 45.1, lng: 24.3667 },
  mangalia: { lat: 43.8159, lng: 28.5832 },
};

// ---------------------------------------------------------------------------
// Valid categories
// ---------------------------------------------------------------------------

const VALID_CATEGORIES = [
  "vehicles",
  "sports-equipment",
  "tools-equipment",
  "appliances-electronics",
  "events-parties",
  "medical-equipment",
  "home-household",
  "garden-outdoor",
  "fashion-clothing",
  "baby-children",
  "musical-instruments",
  "travel-car-accessories",
  "others",
] as const;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Lowercase, without Romanian diacritics, for fuzzy matching of cities and titles. */
function plainText(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "") // strip combining marks
    .replace(/[đ]/g, "d")
    .replace(/\s+/g, " ");
}

function lookupCity(input: string): CityCoords | null {
  const key = plainText(input);
  if (!key) return null;

  // Direct match
  if (Object.hasOwn(ROMANIAN_CITIES, key)) return ROMANIAN_CITIES[key];

  // Match with dashes instead of spaces
  const dashed = key.replace(/ /g, "-");
  if (Object.hasOwn(ROMANIAN_CITIES, dashed)) return ROMANIAN_CITIES[dashed];

  // Partial / starts-with match
  for (const [cityKey, coords] of Object.entries(ROMANIAN_CITIES)) {
    if (cityKey.startsWith(key) || key.startsWith(cityKey)) {
      return coords;
    }
  }

  return null;
}

/** Calculate bounding box around a point. */
function getBoundaries(lat: number, lng: number, radiusKm: number = 25) {
  const latDelta = radiusKm / 111;
  const lngDelta = radiusKm / (111 * Math.cos((lat * Math.PI) / 180));
  return {
    northLat: lat + latDelta,
    southLat: lat - latDelta,
    eastLng: lng + lngDelta,
    westLng: lng - lngDelta,
  };
}

/** One tool's answer. */
function textResult(text: string) {
  return { content: [{ type: "text" as const, text }] };
}

/** Slugify a string for URL building. */
function slugify(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

// ---------------------------------------------------------------------------
// API response types
// ---------------------------------------------------------------------------

interface CarInfo {
  Make?: string;
  Model?: string;
  Year?: number;
  /** The place in FUELS / TRANSMISSIONS. */
  FuelType?: number | null;
  TransmisionType?: number | null;
  Seats?: number;
}

interface SearchListing {
  Id: string;
  Title: string;
  Price: number;
  City: string;
  ImageUrls?: string[];
  CategoryName?: string;
  SubcategoryName?: string;
  ReviewRate?: number;
  NumberOfReviews?: number;
  TotalRents?: number;
  Owner?: string;
  Car?: CarInfo;
  /** false = it can't be booked for the searched days (the search returns those too, after the free ones). */
  IsAvailableForRange?: boolean;
}

interface SearchResult {
  AreaItems: SearchListing[];
  ProximityItems: SearchListing[];
}

interface TopBooking {
  BookingId: string;
  Title: string;
  Rating?: number;
  City: string;
  Price: number;
  NumberOfTrips?: number;
  CategoryName?: string;
  OwnerUsername?: string;
}

interface Category {
  Id: string;
  Key: string;
  Name: string;
  SubCategories?: { Name: string }[];
}

// ---------------------------------------------------------------------------
// Formatters
// ---------------------------------------------------------------------------

// The API sends these two as numbers
const FUELS = ["Gasoline", "Diesel", "LPG", "Electric", "Hybrid"];
const TRANSMISSIONS = ["Manual", "Automatic"];

function formatListing(item: SearchListing, index: number): string {
  const citySlug = slugify(item.City || "");
  const catSlug = slugify(item.CategoryName || "other");
  const titleSlug = slugify(item.Title || "listing");
  const link = `https://rentx.ro/ro/rent/${citySlug}/${catSlug}/${titleSlug}/${item.Id}`;

  const lines: string[] = [
    `${index}. ${item.Title}`,
    `   Price: ${item.Price} RON/day`,
    `   City: ${item.City}`,
  ];

  if (item.CategoryName) {
    lines.push(
      `   Category: ${item.CategoryName}${item.SubcategoryName ? " > " + item.SubcategoryName : ""}`
    );
  }

  if (item.ReviewRate != null && item.ReviewRate > 0) {
    lines.push(
      `   Rating: ${item.ReviewRate.toFixed(1)}/5 (${item.NumberOfReviews ?? 0} reviews)`
    );
  }

  if (item.TotalRents != null && item.TotalRents > 0) {
    lines.push(`   Total rentals: ${item.TotalRents}`);
  }

  if (item.Car) {
    const c = item.Car;
    const carParts: string[] = [];
    if (c.Make) carParts.push(c.Make);
    if (c.Model) carParts.push(c.Model);
    if (c.Year) carParts.push(String(c.Year));
    if (carParts.length) lines.push(`   Car: ${carParts.join(" ")}`);
    const fuel = FUELS[c.FuelType ?? -1];
    if (fuel) lines.push(`   Fuel: ${fuel}`);
    const transmission = TRANSMISSIONS[c.TransmisionType ?? -1];
    if (transmission) lines.push(`   Transmission: ${transmission}`);
    if (c.Seats) lines.push(`   Seats: ${c.Seats}`);
  }

  if (item.Owner) {
    lines.push(`   Owner: ${item.Owner}`);
  }

  lines.push(`   Link: ${link}`);

  return lines.join("\n");
}

function formatTopBooking(item: TopBooking, index: number): string {
  const citySlug = slugify(item.City || "");
  const catSlug = slugify(item.CategoryName || "other");
  const titleSlug = slugify(item.Title || "listing");
  const link = `https://rentx.ro/ro/rent/${citySlug}/${catSlug}/${titleSlug}/${item.BookingId}`;

  const lines: string[] = [
    `${index}. ${item.Title}`,
    `   Price: ${item.Price} RON/day`,
    `   City: ${item.City}`,
  ];

  if (item.CategoryName) {
    lines.push(`   Category: ${item.CategoryName}`);
  }

  if (item.Rating != null && item.Rating > 0) {
    lines.push(`   Rating: ${item.Rating.toFixed(1)}/5`);
  }

  if (item.NumberOfTrips != null && item.NumberOfTrips > 0) {
    lines.push(`   Total rentals: ${item.NumberOfTrips}`);
  }

  if (item.OwnerUsername) {
    lines.push(`   Owner: ${item.OwnerUsername}`);
  }

  lines.push(`   Link: ${link}`);

  return lines.join("\n");
}

// ---------------------------------------------------------------------------
// MCP Server
// ---------------------------------------------------------------------------

const LISTING_ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
/** Around the whole country, wider than any search of the site. */
const ROMANIA = { northLat: "49.01", southLat: "42.99", eastLng: "31.01", westLng: "18.99" };

const MAX_SEARCH_RESULTS = 10;
/** The most the API answers. It does not order by how well the words match, so the best of these are shown. */
const SEARCH_PAGE_SIZE = 50;
const MAX_SUGGESTIONS = 20;
/** Any one word is enough for the search, so these would find most of the site. */
const SMALL_WORDS = new Set("de la cu si in din pe pt pentru un o sau mai a al the for and of to with or".split(" "));
const COULD_NOT_SEARCH =
  "Could not search RentX.ro right now. This does not mean that there are no listings. Please try again in a minute.";

function createServer() {
  const server = new McpServer({
    name: "rentx",
    version: "1.0.0",
  });

// Tool 1: search_rentals
server.registerTool(
  "search_rentals",
  {
    description:
      "Search for items to rent on RentX.ro — Romania's rental marketplace. Search cars, equipment, electronics and more by location, dates, and category.",
    inputSchema: {
      city: z
        .string()
        .describe(
          "Romanian city name (e.g. București, Cluj-Napoca, Timișoara)"
        ),
      startDate: z
        .string()
        .optional()
        .describe("Start date in YYYY-MM-DD format. With both dates, only listings that can be booked then are returned"),
      endDate: z
        .string()
        .optional()
        .describe("End date in YYYY-MM-DD format, after the start date"),
      category: z
        .enum(VALID_CATEGORIES)
        .optional()
        .describe("Rental category filter"),
      keyword: z
        .string()
        .optional()
        .describe("Search keyword to filter results"),
    },
  },
  async ({ city, startDate, endDate, category, keyword }) => {
    // Resolve city coordinates
    const coords = lookupCity(city);
    if (!coords) {
      const available = [
        "București",
        "Cluj-Napoca",
        "Timișoara",
        "Iași",
        "Constanța",
        "Brașov",
        "Craiova",
        "Oradea",
        "Sibiu",
        "Galați",
        "Ploiești",
        "Arad",
        "Pitești",
        "Bacău",
        "Târgu Mureș",
        "Baia Mare",
        "Buzău",
        "Suceava",
        "Satu Mare",
        "Botoșani",
        "Piatra Neamț",
        "Alba Iulia",
        "Deva",
        "Bistrița",
        "Brăila",
        "Tulcea",
        "Târgu Jiu",
        "Focșani",
        "Râmnicu Vâlcea",
        "Mangalia",
      ];
      return {
        content: [
          {
            type: "text" as const,
            text: `City "${city}" not found. Supported cities: ${available.join(", ")}`,
          },
        ],
      };
    }

    // The API needs both days. Without a full period: one day, from the given start or from today.
    const start = startDate ?? today();
    const end = endDate ?? nextDay(start);
    const problem = periodProblem(start, end);
    if (problem) return textResult(problem);

    const query = new URLSearchParams({ startDate: start, endDate: end, pageSize: String(SEARCH_PAGE_SIZE) });
    for (const [side, value] of Object.entries(getBoundaries(coords.lat, coords.lng))) query.set(side, String(value));
    const allWords = (keyword ?? "").split(/\s+/).filter(Boolean);
    const mainWords = allWords.filter((word) => !SMALL_WORDS.has(plainText(word)));
    const words = mainWords.length > 0 ? mainWords : allWords;
    if (words.length > 0) query.set("KeywordSearch", words.join(" "));

    const deadline = Date.now() + TIME_LIMIT_MS;
    if (category) {
      // The search takes the category's id
      const categories = await apiGet<Category[]>("/categories/getAll", { deadline });
      if (!categories) return textResult(COULD_NOT_SEARCH);
      const id = categories.Data.find((c) => c.Key === category)?.Id;
      if (!id) return textResult(`There is no category "${category}" on RentX.ro right now. Use get_categories to see the categories.`);
      query.set("category", id);
    }

    const result = await apiGet<SearchResult>(`/bookings/getInAreaByCategory?${query}`, { deadline });
    if (!result) return textResult(COULD_NOT_SEARCH);

    const found = [...result.Data.AreaItems, ...result.Data.ProximityItems];
    if (found.length === 0) {
      return textResult(
        `No rental listings matched your search near ${city}.${keyword ? ` Keyword: "${keyword}"` : ""}${category ? ` Category: ${category}` : ""}`
      );
    }

    // Asked for a period: only what can be booked then. Otherwise everything, and a listing that is not free on that day says so.
    const hasPeriod = Boolean(startDate && endDate);
    const isFree = (item: SearchListing) => item.IsAvailableForRange === true;
    const inTitle = (item: SearchListing, of: string[]) => of.filter((word) => plainText(item.Title).includes(plainText(word))).length;
    const listings = (hasPeriod ? found.filter(isFree) : found)
      .sort((a, b) => Number(isFree(b)) - Number(isFree(a)) || inTitle(b, words) - inTitle(a, words) || inTitle(b, allWords) - inTitle(a, allWords))
      .slice(0, MAX_SEARCH_RESULTS);
    if (listings.length === 0) {
      return textResult(`There are rental listings near ${city} that match, but none can be booked from ${start} to ${end}. Try other dates.`);
    }

    const header = hasPeriod
      ? `Found ${listings.length} rental listing(s) near ${city}, available from ${start} to ${end}:`
      : `Found ${listings.length} rental listing(s) near ${city} (no full period was given, so availability is for ${start} to ${end}):`;
    const formatted = listings
      .map((item, i) => formatListing(item, i + 1) + (isFree(item) ? "" : `\n   NOT available from ${start} to ${end}`))
      .join("\n\n");

    return textResult(`${header}\n\n${formatted}${hasPeriod ? `\n\n${WHOLE_DAYS_ONLY}` : ""}`);
  }
);

// Tool 2: get_popular_rentals
server.registerTool(
  "get_popular_rentals",
  {
    description:
      "Get the most popular and top-rated rental listings on RentX.ro",
    inputSchema: {
      limit: z
        .number()
        .int()
        .min(1)
        .max(50)
        .optional()
        .describe("Number of results to return (default 10, max 50)"),
    },
  },
  async ({ limit }) => {
    const pageSize = limit ?? 10;

    // One page of the list: the listings are in its own Data
    const result = await apiGet<{ Data: TopBooking[] }>(
      `/bookings/getTopBookings?page=1&pageSize=${pageSize}`
    );
    const listings = result?.Data.Data;

    if (!listings || listings.length === 0) {
      return textResult("Could not retrieve popular listings at this time. Please try again later.");
    }

    const header = `Top ${listings.length} popular rental listing(s) on RentX.ro:`;
    const formatted = listings.map((item, i) => formatTopBooking(item, i + 1)).join("\n\n");

    return textResult(`${header}\n\n${formatted}`);
  }
);

// Tool 3: check_availability
server.registerTool(
  "check_availability",
  {
    description:
      "Check if a specific RentX listing is available for given dates",
    inputSchema: {
      listingId: z.string().describe("The listing/booking ID (GUID)"),
      startDate: z
        .string()
        .describe("Start date in YYYY-MM-DD format"),
      endDate: z
        .string()
        .describe("End date in YYYY-MM-DD format"),
    },
  },
  async ({ listingId, startDate, endDate }) => {
    const problem = periodProblem(startDate, endDate);
    if (problem) return textResult(problem);

    if (!LISTING_ID.test(listingId)) return textResult(`"${listingId}" is not a listing ID. It is the last part of the listing's link, 36 characters long.`);

    // The search for this one listing, in the whole country. Never from memory: it can be taken in the meantime.
    const query = new URLSearchParams({ startDate, endDate, ...ROMANIA, ids: listingId, pageSize: "1" });
    const result = await apiGet<SearchResult>(`/bookings/getInAreaByCategory?${query}`, { remember: false });

    return textResult(availabilityText(result, listingId, startDate, endDate));
  }
);

// Tool 4: get_categories
server.registerTool(
  "get_categories",
  {
    description: "Get all rental categories available on RentX.ro",
  },
  async () => {
    const result = await apiGet<Category[]>("/categories/getAll");
    if (!result) return textResult("Could not retrieve categories. Please try again later.");

    const categories = result.Data.map((c, i) => {
      const kinds = (c.SubCategories ?? []).map((s) => s.Name).join(", ");
      return `${i + 1}. ${c.Name} (${c.Key})${kinds ? `: ${kinds}` : ""}`;
    });

    return textResult(`RentX.ro categories (the word in brackets is the category for search_rentals):\n\n${categories.join("\n")}`);
  }
);

// Tool 5: search_suggestions
server.registerTool(
  "search_suggestions",
  {
    description:
      "Get search suggestions/autocomplete for rental queries on RentX.ro",
    inputSchema: {
      query: z
        .string()
        .min(1)
        .describe("Search text to get suggestions for"),
    },
  },
  async ({ query }) => {
    const result = await apiGet<{ Suggestions: string[] }>(`/bookings/getKeywordSuggestions?q=${encodeURIComponent(query)}`);
    if (!result) return textResult("Could not get suggestions right now. Please try again in a minute.");

    // Titles come first, then every single word of the descriptions that matches: often hundreds, and possibly a phone number
    const suggestions = result.Data.Suggestions.filter((s) => s.replace(/\D/g, "").length < 9).slice(0, MAX_SUGGESTIONS);
    if (suggestions.length === 0) return textResult(`No suggestions found for "${query}".`);

    return textResult(`Search suggestions for "${query}":\n\n${suggestions.map((s, i) => `${i + 1}. ${s}`).join("\n")}`);
  }
);

  return server;
}

// ---------------------------------------------------------------------------
// Smithery hosted mode — export for capability scanning
// ---------------------------------------------------------------------------

export function createSandboxServer() {
  return createServer();
}

// ---------------------------------------------------------------------------
// HTTP entrypoint (when PORT env var is set — for public hosting)
// ---------------------------------------------------------------------------

/** Far more than any question to these tools needs. */
const MAX_BODY_BYTES = 1_000_000;

async function startHttpServer() {
  const port = parseInt(process.env.PORT || "3000", 10);

  const httpServer = http.createServer((req, res) => {
    // A caller who hangs up in the middle of a question ends here: uncaught, it would stop the whole server
    answerHttp(req, res).catch((err) => {
      console.error("Request failed:", err);
      if (!res.headersSent) res.writeHead(500);
      res.end();
    });
  });

  async function answerHttp(req: http.IncomingMessage, res: http.ServerResponse) {
    // CORS — allow any AI assistant or browser to call this endpoint
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    res.setHeader(
      "Access-Control-Allow-Headers",
      "Content-Type, Accept, Mcp-Session-Id"
    );

    if (req.method === "OPTIONS") {
      res.writeHead(204);
      res.end();
      return;
    }

    // Health check
    if (req.url === "/health" || req.url === "/") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({ status: "ok", server: "rentx-mcp-server", version: VERSION })
      );
      return;
    }

    // MCP endpoint
    if (req.url === "/mcp") {
      let parsedBody: unknown;

      if (req.method === "POST") {
        const chunks: Buffer[] = [];
        let size = 0;
        for await (const chunk of req) {
          size += (chunk as Buffer).length;
          if (size > MAX_BODY_BYTES) {
            res.writeHead(413, { "Content-Type": "application/json", Connection: "close" });
            res.end(JSON.stringify({ error: "Request too large" }));
            return;
          }
          chunks.push(chunk as Buffer);
        }
        const raw = Buffer.concat(chunks).toString("utf-8");
        if (raw) {
          try {
            parsedBody = JSON.parse(raw);
          } catch {
            res.writeHead(400, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ error: "Invalid JSON body" }));
            return;
          }
        }
      }

      const transport = new StreamableHTTPServerTransport({
        sessionIdGenerator: undefined, // stateless — no session affinity needed
      });
      const server = createServer();
      await server.connect(transport);
      await transport.handleRequest(req, res, parsedBody);
      return;
    }

    res.writeHead(404, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: "Not found" }));
  }

  httpServer.listen(port, () => {
    console.log(`RentX MCP HTTP server listening on port ${port}`);
    console.log(`MCP endpoint: POST http://0.0.0.0:${port}/mcp`);
  });
}

// ---------------------------------------------------------------------------
// Stdio entrypoint (npx / local use)
// ---------------------------------------------------------------------------

async function main() {
  const server = createServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("RentX MCP server started (stdio transport)");
}

// ---------------------------------------------------------------------------
// Entry point — HTTP when PORT is set, stdio otherwise
// ---------------------------------------------------------------------------

if (process.env.PORT) {
  startHttpServer().catch((err) => {
    console.error("Fatal error starting HTTP server:", err);
    process.exit(1);
  });
} else {
  main().catch((err) => {
    console.error("Fatal error starting RentX MCP server:", err);
    process.exit(1);
  });
}
