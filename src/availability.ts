/**
 * What GET api/Reservations/CheckAvailability answers. NOTE: Data is "is unavailable" — true means the listing can NOT be booked for the
 * dates (already booked, listing not bookable, dates outside the owner's window); false means it can be booked.
 */
export interface CheckAvailabilityResponse {
  Success: boolean;
  Data?: boolean | null;
  Errors?: string[] | null;
}

/**
 * The check_availability tool's answer. Only Success with Data === false reports the listing as available; anything else (booked, a failure,
 * a missing value) reports it as NOT available, so a booked listing is never called free. null = the API could not be reached.
 */
export function availabilityText(
  result: CheckAvailabilityResponse | null,
  startDate: string,
  endDate: string
): string {
  if (!result) {
    return "Could not check availability. The listing ID may be invalid or the service is temporarily unavailable.";
  }

  if (result.Success && result.Data === false) {
    return `The listing is AVAILABLE from ${startDate} to ${endDate}. You can proceed to book it on RentX.ro.`;
  }

  return `The listing is NOT available for the requested dates (${startDate} to ${endDate}). Try different dates.`;
}
