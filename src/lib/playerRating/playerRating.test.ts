import { describe, expect, it } from "vitest";
import { players } from "../../data/players/players";
import { playerRating } from "./playerRating";
import { playerOverallRating } from "./playerOverallRating";

describe("playerRating", () => {
  it("calcule la note joueur à partir des pondérations de référence", () => {
    expect(playerRating(players[0])).toBe(75);
  });

  it("ne retourne aucune note globale sans match joué", () => {
    expect(playerOverallRating({
      overall_rating: 51,
      matches_played: 0,
    })).toBeUndefined();
  });
});
