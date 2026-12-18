import type { MatchSlot } from "../../types";

export function selectHomeMatches(matches: MatchSlot[], now = new Date()) {
  const chronological = [...matches].sort((a, b) =>
    `${a.date}T${a.time}`.localeCompare(`${b.date}T${b.time}`),
  );
  const upcoming = chronological.filter((match) =>
    (!match.status || match.status === "scheduled") &&
    new Date(`${match.date}T${match.time}`).getTime() >= now.getTime(),
  );
  return {
    next: upcoming[0],
    following: upcoming.slice(1),
    latest: chronological.filter((match) => match.status === "finished").at(-1),
    active: chronological.filter((match) => match.status === "in_progress" || match.status === "paused"),
  };
}
