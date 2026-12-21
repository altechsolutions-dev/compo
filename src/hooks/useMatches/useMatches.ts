import { useEffect, useEffectEvent, useMemo, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { currentPlayerId } from "../../data/currentPlayerId/currentPlayerId";
import { players } from "../../data/players/players";
import { readMatches } from "../../data/readMatches/readMatches";
import { supabase } from "../../lib/supabase/supabase";
import { useDrawerTransition } from "../useDrawerTransition/useDrawerTransition";
import type { MatchGoal, MatchSlot, OrganizationMember } from "../../types";

type MatchSlotRow = {
  id: string;
  created_by?: string;
  match_date: string;
  match_time: string;
  venue: string;
  max_players: number;
  attendees: string[];
  attendee_names?: Record<string, string>;
  status?: MatchSlot["status"];
  started_at?: string | null;
  elapsed_seconds?: number;
  team_a?: string[] | null;
  team_b?: string[] | null;
  goals?: {
    id: string;
    scorer_id: string;
    team: number;
    elapsed_seconds: number;
    created_at: string;
    undoable?: boolean;
  }[];
};

type UseMatchesOptions = {
  session: Session | null;
  organizationId: string | null;
  organizationMembers: OrganizationMember[];
  isLiveView?: boolean;
};

function retainLocalMatchChanges(
  loaded: MatchSlot[],
  current: MatchSlot[],
  snapshot: MatchSlot[],
) {
  return loaded.map((match) => {
    const local = current.find((item) => item.id === match.id);
    const previous = snapshot.find((item) => item.id === match.id);
    // A stale snapshot must not undo any locally confirmed match action.
    return local && (local !== previous || local.goals?.some((goal) => goal.pending))
      ? local
      : match;
  });
}

export function useMatches({
  session,
  organizationId,
  organizationMembers,
  isLiveView = false,
}: UseMatchesOptions) {
  const [storedMatches, setMatches] = useState(() =>
    supabase && session ? [] : readMatches(),
  );
  const scope = session && organizationId ? `${session.user.id}:${organizationId}` : "";
  const [loadedScope, setLoadedScope] = useState("");
  const isLoadingMatches = Boolean(supabase && scope && loadedScope !== scope);
  const isMatchScopeCurrent = !supabase || !session || Boolean(scope && loadedScope === scope);
  const matches = useMemo(() => isMatchScopeCurrent ? storedMatches : [], [isMatchScopeCurrent, storedMatches]);
  const [selectedMatchId, setSelectedMatchId] = useState(matches[0]?.id ?? "");
  const [matchFilter, setMatchFilter] = useState<
    "all" | "available" | "finished"
  >("all");
  const [matchDrawerRequestedOpen, setMatchDrawerRequestedOpen] =
    useState(false);
  const matchDrawerTransition = useDrawerTransition(matchDrawerRequestedOpen);
  const [matchNotice, setMatchNotice] = useState("");
  const [matchLoadNotice, setMatchLoadNotice] = useState("");
  const sessionUserId = session?.user.id ?? null;
  const getLoadedState = useEffectEvent(() => ({
    matches: storedMatches,
    scope: loadedScope,
  }));

  useEffect(() => {
    if (supabase && session) return;
    localStorage.setItem("compo-matches", JSON.stringify(matches));
  }, [matches, session]);

  useEffect(() => {
    if (!supabase || !sessionUserId || !organizationId) return;

    let cancelled = false;
    const { matches: snapshot, scope: requestLoadedScope } = getLoadedState();
    void supabase
      .rpc("get_match_slots", { p_organization_id: organizationId })
      .then(({ data, error }) => {
        if (cancelled) return;
        setLoadedScope(scope);
        if (error) {
          if (requestLoadedScope !== scope) setMatches([]);
          setMatchLoadNotice(`Impossible de charger les matchs : ${error.message}`);
          return;
        }
        const loadedMatches = ((data ?? []) as MatchSlotRow[])
          .filter((row) => row.status !== "cancelled")
          .map(
            (row): MatchSlot => ({
              id: row.id,
              createdBy: row.created_by,
              date: row.match_date,
              time: row.match_time,
              venue: row.venue,
              maxPlayers: row.max_players,
              attendees: row.attendees ?? [],
              attendeeNames: row.attendee_names ?? {},
              status: row.status ?? "scheduled",
              startedAt: row.started_at ?? undefined,
              elapsedSeconds: row.elapsed_seconds ?? 0,
              teams:
                row.team_a && row.team_b ? [row.team_a, row.team_b] : undefined,
              goals: (row.goals ?? []).map(
                (goal): MatchGoal => ({
                  id: goal.id,
                  scorerId: goal.scorer_id,
                  team: goal.team === 0 ? 0 : 1,
                  elapsedSeconds: goal.elapsed_seconds,
                  createdAt: goal.created_at,
                  undoable: goal.undoable ?? false,
                }),
              ),
            }),
          );
        setMatches((current) => requestLoadedScope === scope
          ? retainLocalMatchChanges(loadedMatches, current, snapshot)
          : loadedMatches);
        setSelectedMatchId((current) =>
          loadedMatches.some((match) => match.id === current)
            ? current
            : (loadedMatches[0]?.id ?? ""),
        );
        setMatchLoadNotice("");
      });

    return () => {
      cancelled = true;
    };
  }, [isLiveView, organizationId, sessionUserId, scope]);

  useEffect(() => {
    if (!supabase || !sessionUserId || !organizationId) return;
    let cancelled = false;
    const refreshTimer = window.setInterval(() => {
      const { matches: snapshot } = getLoadedState();
      void supabase
        ?.rpc("get_match_slots", { p_organization_id: organizationId })
        .then(({ data, error }) => {
          if (cancelled || error) return;
          const loadedMatches = ((data ?? []) as MatchSlotRow[])
            .filter((row) => row.status !== "cancelled")
            .map(
              (row): MatchSlot => ({
                id: row.id,
                createdBy: row.created_by,
                date: row.match_date,
                time: row.match_time,
                venue: row.venue,
                maxPlayers: row.max_players,
                attendees: row.attendees ?? [],
                attendeeNames: row.attendee_names ?? {},
                status: row.status ?? "scheduled",
                startedAt: row.started_at ?? undefined,
                elapsedSeconds: row.elapsed_seconds ?? 0,
                teams:
                  row.team_a && row.team_b
                    ? [row.team_a, row.team_b]
                    : undefined,
                goals: (row.goals ?? []).map((goal) => ({
                  id: goal.id,
                  scorerId: goal.scorer_id,
                  team: goal.team === 0 ? (0 as const) : (1 as const),
                  elapsedSeconds: goal.elapsed_seconds,
                  createdAt: goal.created_at,
                  undoable: goal.undoable ?? false,
                })),
              }),
            );
          setMatches((current) => retainLocalMatchChanges(loadedMatches, current, snapshot));
          setSelectedMatchId((current) =>
            loadedMatches.some((match) => match.id === current)
              ? current
              : (loadedMatches[0]?.id ?? ""),
          );
        });
    }, 60_000);
    return () => {
      cancelled = true;
      window.clearInterval(refreshTimer);
    };
  }, [organizationId, sessionUserId]);

  function openMatchDrawer(matchId: string) {
    setSelectedMatchId(matchId);
    setMatchDrawerRequestedOpen(true);
  }

  function closeMatchDrawer() {
    setMatchDrawerRequestedOpen(false);
  }

  const currentAttendeeId = session?.user.id ?? currentPlayerId;
  const selectedMatch = matches.find((match) => match.id === selectedMatchId);
  const allMatches = matches;
  const visibleMatches = matches.filter(
    (match) => match.status !== "finished" && match.status !== "cancelled",
  );
  const filteredMatches =
    matchFilter === "finished"
      ? matches.filter((match) => match.status === "finished")
      : visibleMatches.filter(
          (match) =>
            matchFilter === "all" ||
            match.status === "in_progress" ||
            match.status === "paused" ||
            match.attendees.length < match.maxPlayers,
        );
  const playerNames = Object.fromEntries([
    ...players.map((player) => [player.id, player.name]),
    ...organizationMembers.map((member) => [
      member.user_id,
      member.display_name,
    ]),
    ...matches.flatMap((match) => Object.entries(match.attendeeNames ?? {})),
  ]);

  return {
    isLoadingMatches,
    matches,
    allMatches,
    setMatches,
    selectedMatchId,
    setSelectedMatchId,
    selectedMatch,
    matchFilter,
    setMatchFilter,
    matchDrawerOpen: matchDrawerTransition.open,
    matchDrawerMounted: matchDrawerTransition.mounted,
    matchNotice: matchNotice || matchLoadNotice,
    setMatchNotice,
    currentAttendeeId,
    visibleMatches,
    filteredMatches,
    playerNames,
    openMatchDrawer,
    closeMatchDrawer,
  };
}
