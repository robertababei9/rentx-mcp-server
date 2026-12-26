// The one way this server asks rentx.ro: its public routes, with a time limit, a short memory and a limit per minute.

export const VERSION = "1.0.4";
const USER_AGENT = `RentX-MCP/${VERSION} (+https://rentx.ro)`;

/** The routes the site's own pages use. RENTX_API_URL names another copy of the site; api.rentx.ro never worked but is still set in places. */
export function siteApi(setting: string | undefined): string {
  if (!setting || /\/\/api\.rentx\.ro(\/|$)/i.test(setting)) return "https://rentx.ro/api";
  return setting.replace(/\/+$/, "");
}
const BASE_URL = siteApi(process.env.RENTX_API_URL);
/** How long one tool may ask the API, all its questions together. */
export const TIME_LIMIT_MS = 15_000;

/** How long an answer is given again without asking the API (assistants often repeat the same question). */
const MEMORY_MS = 60_000;
const MEMORY_SIZE = 50;

/** Everybody who uses the hosted server shares this limit, so that no assistant can load the API with it. */
const MAX_REQUESTS_PER_MINUTE = 60;

export interface ApiResponse<T> {
  Success: boolean;
  Data: T;
}

const memory = new Map<string, { until: number; answer: Promise<unknown> }>();
let requestTimes: number[] = [];

/**
 * GET {BASE_URL}{path}. null = no usable answer (unreachable, too slow, an HTTP error, Success = false, over the limit): the tools then say
 * that they could not ask, never that there is nothing. remember: false for answers that must be true this second. deadline: for a tool's
 * second question, when its first one has used a part of the time.
 */
export function apiGet<T>(path: string, { remember = true, deadline = Date.now() + TIME_LIMIT_MS } = {}): Promise<ApiResponse<T> | null> {
  const now = Date.now();
  const known = memory.get(path);
  if (known && known.until > now) return known.answer as Promise<ApiResponse<T> | null>;

  const answer = request<T>(path, deadline);
  if (remember) {
    memory.delete(path); // so that it goes to the end: the first key is always the oldest
    memory.set(path, { until: now + MEMORY_MS, answer });
    if (memory.size > MEMORY_SIZE) memory.delete(memory.keys().next().value!);
    void answer.then((result) => {
      if (!result && memory.get(path)?.answer === answer) memory.delete(path);
    });
  }
  return answer;
}

async function request<T>(path: string, deadline: number): Promise<ApiResponse<T> | null> {
  const now = Date.now();
  requestTimes = requestTimes.filter((time) => time > now - 60_000);
  if (requestTimes.length >= MAX_REQUESTS_PER_MINUTE) {
    console.error(`Over ${MAX_REQUESTS_PER_MINUTE} API requests a minute, not asked: ${path}`);
    return null;
  }
  requestTimes.push(now);

  try {
    const response = await fetch(`${BASE_URL}${path}`, {
      headers: { Accept: "application/json", "User-Agent": USER_AGENT },
      signal: AbortSignal.timeout(Math.max(1, deadline - Date.now())), // also stops an answer that hangs in the middle
    });
    if (!response.ok) {
      console.error(`API error: ${response.status} ${response.statusText}: ${path}`);
      return null;
    }

    const result = (await response.json()) as ApiResponse<T> | null;
    return result?.Success && result.Data != null ? result : null;
  } catch (err) {
    console.error(`Request failed for ${path}:`, err);
    return null;
  }
}
