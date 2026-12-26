import type { ApiResponse } from "./api.js";

/**
 * The check_availability tool's answer. NOTE: Data of GET api/Reservations/CheckAvailability is "is unavailable": true means the listing can
 * NOT be booked for the dates (already booked, listing not bookable, dates outside the owner's window), false means it can be booked. Only
 * false reports the listing as available, so a booked listing is never called free. null = the API gave no usable answer.
 */
export function availabilityText(
  result: ApiResponse<boolean | null | undefined> | null,
  startDate: string,
  endDate: string
): string {
  if (!result?.Success) {
    return "Could not check availability. The listing ID may be invalid or the service is temporarily unavailable, so the listing may be free or taken. Please check the ID or try again in a minute.";
  }

  if (result.Data === false) {
    return `The listing is AVAILABLE from ${startDate} to ${endDate}. You can proceed to book it on RentX.ro.`;
  }

  return `The listing is NOT available for the requested dates (${startDate} to ${endDate}). Try different dates.`;
}
