import { describe, expect, it } from "vitest";
import type { MatchSlot } from "../../types";
import { selectHomeMatches } from "./selectHomeMatches";

function slot(id: string, date: string, status?: MatchSlot["status"]): MatchSlot {
  return { id, date, time: "19:30", venue: id, maxPlayers: 10, attendees: [], status };
}

describe("selectHomeMatches", () => {
  it("ordonne tous les matchs programmés, y compris les matchs passés", () => {
    const matches = [
      slot("later", "2030-06-22", "scheduled"),
      slot("old", "2030-06-01", "finished"),
      slot("cancelled", "2030-06-15", "cancelled"),
      slot("live", "2030-06-14", "in_progress"),
      slot("latest", "2030-06-12", "finished"),
      slot("past-scheduled", "2030-06-13", "scheduled"),
      slot("next", "2030-06-16"),
      slot("paused", "2030-06-14", "paused"),
    ];
    const result = selectHomeMatches(matches);
    expect(result.next?.id).toBe("past-scheduled");
    expect(result.latest?.id).toBe("latest");
    expect(result.following.map((match) => match.id)).toEqual(["next", "later"]);
    expect(result.active.map((match) => match.id)).toEqual(["live", "paused"]);
    expect(matches[0].id).toBe("later");
  });

  it("ordonne les heures du même jour et garde les états vides indépendants", () => {
    const result = selectHomeMatches([
      { ...slot("already-started", "2030-06-15"), time: "19:29" },
      slot("now", "2030-06-15"),
      { ...slot("later", "2030-06-15"), time: "20:00" },
    ]);
    expect(result.next?.id).toBe("already-started");
    expect(result.following.map((match) => match.id)).toEqual(["now", "later"]);
    expect(result.latest).toBeUndefined();
    expect(selectHomeMatches([])).toEqual({ next: undefined, latest: undefined, following: [], active: [] });
  });
});
