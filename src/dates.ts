/** Today in Romania, YYYY-MM-DD (the hosted server's own clock is UTC). */
export function today(now = new Date()): string {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Bucharest" }).format(now);
}

export function nextDay(day: string): string {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10);
}

function isDay(text: string): boolean {
  const date = new Date(`${text}T00:00:00Z`);
  return /^\d{4}-\d{2}-\d{2}$/.test(text) && !Number.isNaN(date.getTime()) && date.toISOString().startsWith(text);
}

/** What is wrong with a rental period, as a sentence for the assistant, or null when it can be asked for. */
export function periodProblem(startDate: string, endDate: string): string | null {
  if (!isDay(startDate) || !isDay(endDate)) return "Invalid date format. Please use YYYY-MM-DD.";
  if (startDate < today()) return `The start date ${startDate} is in the past. Today is ${today()}. Please use a later start date.`;
  if (endDate <= startDate) return "The end date must be after the start date (to rent for one day, use the next day as the end date).";
  return null;
}
