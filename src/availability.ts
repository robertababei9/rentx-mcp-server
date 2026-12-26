import type { ApiResponse } from "./api.js";

/** What the search says about one listing for the asked days. */
interface FoundListing {
  Id: string;
  IsAvailableForRange?: boolean | null;
}

/** A listing's page, from its ID alone (the site leads on to the full address). */
const listingPage = (listingId: string) => `https://rentx.ro/ro/booking/${listingId.toLowerCase()}`;

/** The search looks at whole days, so "available" is said together with what only the booking itself checks. */
export const WHOLE_DAYS_ONLY =
  "Checked by whole days. When booking, RentX.ro also checks the weekdays and hours the owner keeps closed, the notice the owner needs, the longest rental, and whether another booking starts on the last day.";

/**
 * The check_availability tool's answer, from the site's search asked for this one listing. The search marks a listing that is booked, outside
 * the period its owner offers it, or needs more notice or a longer period, and leaves out one that is deleted, paused or unknown. Only a card
 * that says it can be booked is reported as available, with WHOLE_DAYS_ONLY. null = no usable answer.
 */
export function availabilityText(
  result: ApiResponse<{ AreaItems: FoundListing[]; ProximityItems: FoundListing[] }> | null,
  listingId: string,
  startDate: string,
  endDate: string
): string {
  if (!result?.Success) {
    return `Could not check availability right now, so the listing may be free or taken. Please try again in a minute, or open the listing: ${listingPage(listingId)}`;
  }

  const listing = [...result.Data.AreaItems, ...result.Data.ProximityItems].find((l) => l.Id.toLowerCase() === listingId.toLowerCase());
  if (!listing) {
    return `NOT available: there is no listing with this ID that can be booked on RentX.ro from ${startDate} to ${endDate}. Please check the ID or try different dates.`;
  }

  if (listing.IsAvailableForRange === true) {
    return `The listing is AVAILABLE from ${startDate} to ${endDate}. ${WHOLE_DAYS_ONLY} Book it here: ${listingPage(listingId)}`;
  }

  return `The listing is NOT available for the requested dates (${startDate} to ${endDate}). Try different dates or a longer period.`;
}
