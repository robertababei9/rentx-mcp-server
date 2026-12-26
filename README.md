# RentX MCP Server

An [MCP (Model Context Protocol)](https://modelcontextprotocol.io/) server for **[RentX.ro](https://www.rentx.ro)** — Romania's rental marketplace where people rent cars, equipment, electronics and more.

Connect this server to any MCP-compatible AI assistant (Claude Desktop, Claude Code, etc.) and it will be able to search listings, check availability, and browse categories on RentX.ro on your behalf.

## Tools

| Tool | Description |
|------|-------------|
| `search_rentals` | Search for items to rent by city, dates, category, and keyword |
| `get_popular_rentals` | Get the most popular and top-rated listings |
| `check_availability` | Check if a specific listing is available for given dates |
| `get_categories` | Get all rental categories |
| `search_suggestions` | Get autocomplete suggestions for search queries |

### search_rentals

Search listings near a Romanian city. Supports 30 major cities with fuzzy matching (diacritics optional).

**Inputs:**
- `city` (required) — Romanian city name (e.g. "București", "Cluj-Napoca", "Timisoara")
- `startDate` (optional) — Start date, YYYY-MM-DD
- `endDate` (optional) — End date, YYYY-MM-DD, after the start date
- `category` (optional) — One of: `vehicles`, `sports-equipment`, `tools-equipment`, `appliances-electronics`, `events-parties`, `medical-equipment`, `home-household`, `garden-outdoor`, `fashion-clothing`, `baby-children`, `musical-instruments`, `travel-car-accessories`, `others`
- `keyword` (optional) — Free-text keyword filter

Returns at most 10 listings, with the titles that hold most of the keywords first. With both dates, only listings that can be booked for the whole period. Without a full period it completes it (from today, or for one day from the start date), says which days it looked at, and marks the listings that are not free then.

### get_popular_rentals

**Inputs:**
- `limit` (optional) — Number of results, 1–50, default 10

### check_availability

**Inputs:**
- `listingId` (required) — The listing GUID
- `startDate` (required) — YYYY-MM-DD
- `endDate` (required) — YYYY-MM-DD, after the start date

Checked by whole days. The weekdays and hours the owner keeps closed, the notice, the longest rental and a booking that starts on the last day are checked by RentX.ro when booking.

### get_categories

No inputs. Returns every category with its key (the `category` of `search_rentals`) and what it holds.

### search_suggestions

**Inputs:**
- `query` (required) — Text to get autocomplete suggestions for

Returns at most 20 suggestions.

### Limits

Every question to RentX.ro stops after 15 seconds. One server asks at most 60 questions a minute and repeats an answer from memory for up to a minute (never for `check_availability`). When RentX.ro cannot be asked, the tools answer "Could not …": that never means that nothing was found or that a listing is free.

## Installation

No installation needed — run directly with npx:

```bash
npx rentx-mcp-server
```

Or install globally:

```bash
npm install -g rentx-mcp-server
```

## Configuration

### Claude Desktop

Add to your `claude_desktop_config.json`:

**macOS:** `~/Library/Application Support/Claude/claude_desktop_config.json`  
**Windows:** `%APPDATA%\Claude\claude_desktop_config.json`

```json
{
  "mcpServers": {
    "rentx": {
      "command": "npx",
      "args": ["rentx-mcp-server"]
    }
  }
}
```

### Claude Code

```bash
claude mcp add rentx npx rentx-mcp-server
```

Or add manually to `.claude/settings.json`:

```json
{
  "mcpServers": {
    "rentx": {
      "command": "npx",
      "args": ["rentx-mcp-server"]
    }
  }
}
```

### Environment variables (optional)

| Variable | Default | Description |
|----------|---------|-------------|
| `RENTX_API_URL` | `https://rentx.ro/api` | Where RentX.ro answers; only for another copy of the site |

## Example queries

Once connected, you can ask your AI assistant things like:

- "Find me a car to rent in Cluj-Napoca next weekend"
- "What are the most popular rentals on RentX?"
- "Search for power tools available in Timișoara"
- "Is listing abc-123 available from June 1 to June 5?"
- "What categories does RentX have?"
- "Search suggestions for 'BMW'"

## Development

```bash
# Watch mode (recompiles on changes)
npm run dev

# Build once
npm run build

# Build and run the tests (node's built-in test runner)
npm test

# Run the server (stdio transport)
npm start
```

## Supported cities

București, Cluj-Napoca, Timișoara, Iași, Constanța, Brașov, Craiova, Oradea, Sibiu, Galați, Ploiești, Arad, Pitești, Bacău, Târgu Mureș, Baia Mare, Buzău, Suceava, Satu Mare, Botoșani, Piatra Neamț, Alba Iulia, Deva, Bistrița, Brăila, Tulcea, Târgu Jiu, Focșani, Râmnicu Vâlcea, Mangalia

City matching is fuzzy — diacritics are optional and common variations are accepted (e.g. "Bucuresti", "Cluj", "Targu Mures" all work).

## License

MIT
