import { useEffect, useRef, useState } from "react";
import { supabase } from "../../lib/supabase/supabase";
import type { MatchSlot } from "../../types";
import { MatchTeamComposition } from "./MatchTeamComposition";

type Teams = [string[], string[]];
type MatchComposition = {
  names: Record<string, string>;
  teams: Teams;
};

function errorMessage(error: unknown) {
  return error && typeof error === "object" && "message" in error
    ? String(error.message)
    : "Erreur inconnue.";
}

export function MatchCompositionPanel({
  match,
  onSaveTeams,
  onStartMatch,
}: {
  match: MatchSlot;
  onSaveTeams?: (teams: Teams) => Promise<boolean>;
  onStartMatch?: (teams: Teams) => void;
}) {
  const [composition, setComposition] = useState<MatchComposition | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const request = useRef(0);
  const mutating = useRef(false);
  const matchId = match.id;

  useEffect(() => {
    let active = true;
    const requestState = request;
    async function refresh() {
      if (!supabase || mutating.current) return;
      const currentRequest = ++request.current;
      try {
        const result = await supabase.rpc("get_match_composition", { p_match_id: matchId });
        if (!active || currentRequest !== request.current) return;
        if (result.error) throw result.error;
        setComposition(result.data as MatchComposition | null);
        setError("");
      } catch (loadError) {
        if (active && currentRequest === request.current) {
          setError(`Impossible de charger la composition : ${errorMessage(loadError)}`);
        }
      } finally {
        if (active && currentRequest === request.current) setLoading(false);
      }
    }
    void refresh();
    const timer = window.setInterval(() => void refresh(), 15_000);
    return () => {
      active = false;
      requestState.current++;
      window.clearInterval(timer);
    };
  }, [matchId]);

  async function saveTeams(teams: Teams) {
    if (!onSaveTeams || !composition) return false;
    mutating.current = true;
    request.current++;
    try {
      const saved = await onSaveTeams(teams);
      if (saved) setComposition({ ...composition, teams });
      return saved;
    } finally {
      mutating.current = false;
    }
  }

  if (loading) return <p role="status">Chargement de la composition…</p>;

  return (
    <>
      {error && <p role="alert">{error}</p>}
      {!composition ? (
        <p role="status">La composition n’est pas encore disponible.</p>
      ) : (
        <MatchTeamComposition
          key={JSON.stringify(composition.teams)}
          isFull
          match={match}
          teams={composition.teams}
          playerNames={composition.names}
          onStartMatch={onStartMatch}
          onSaveTeams={onSaveTeams ? saveTeams : undefined}
        />
      )}
    </>
  );
}
