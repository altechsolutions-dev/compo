import type { OrganizationPlayerStats } from "../../types";

export function playerOverallRating(
  stats?: Pick<OrganizationPlayerStats, "overall_rating" | "matches_played">,
) {
  if (!stats || stats.matches_played <= 0) return undefined;
  return stats.overall_rating;
}
