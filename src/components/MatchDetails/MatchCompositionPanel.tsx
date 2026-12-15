import { useEffect, useRef, useState } from "react";
import { supabase } from "../../lib/supabase/supabase";
import type { MatchSlot } from "../../types";
import { MatchTeamComposition } from "./MatchTeamComposition";

type Teams = [string[], string[]];
type MatchComposition = {
  names: Record<string, string>;
  teams: Teams;
  canRegenerate: boolean;
};

function errorMessage(error: unknown) {
  return error && typeof error === "object" && "message" in error
    ? String(error.message)
    : "Erreur inconnue.";
}

async function loadComposition(matchId: string): Promise<MatchComposition | null> {
  if (!supabase) throw new Error("Le service de composition est indisponible.");
  const { data, error } = await supabase.rpc("get_match_composition", { p_match_id: matchId });
  if (error) throw error;
  return data as MatchComposition | null;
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
  const [isRegenerating, setIsRegenerating] = useState(false);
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
        const result = await loadComposition(matchId);
        if (!active || currentRequest !== request.current) return;
        setComposition(result);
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
      if (saved) {
        setComposition({ ...composition, teams, canRegenerate: false });
        try {
          const updated = await loadComposition(matchId);
          if (!updated) throw new Error("Aucune composition reçue.");
          setComposition(updated);
          setError("");
        } catch (loadError) {
          setError(`Composition enregistrée, mais impossible de vérifier les alternatives : ${errorMessage(loadError)}`);
        }
      }
      return saved;
    } finally {
      mutating.current = false;
    }
  }

  async function regenerate() {
    if (!supabase || !composition || !composition.canRegenerate || mutating.current) return;
    if (!window.confirm("Remplacer la composition actuelle par une autre composition équilibrée ? Les éventuels échanges manuels seront perdus.")) return;
    mutating.current = true;
    request.current++;
    setIsRegenerating(true);
    setError("");
    try {
      const { data, error: regenerateError } = await supabase.rpc("regenerate_match_composition", {
        p_match_id: matchId,
        p_team_a: composition.teams[0],
        p_team_b: composition.teams[1],
      });
      if (regenerateError) throw regenerateError;
      if (!data) throw new Error("Aucune composition reçue.");
      setComposition(data as MatchComposition);
    } catch (regenerateError) {
      setComposition((current) => current ? { ...current, canRegenerate: false } : current);
      setError(`Impossible de régénérer la composition : ${errorMessage(regenerateError)}`);
    } finally {
      mutating.current = false;
      setIsRegenerating(false);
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
          onRegenerate={composition.canRegenerate ? regenerate : undefined}
          isRegenerating={isRegenerating}
        />
      )}
    </>
  );
}
