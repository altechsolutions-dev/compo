import { useEffect, useRef, useState } from "react";
import { supabase } from "../../lib/supabase/supabase";
import type { MatchSlot } from "../../types";
import { MatchTeamComposition } from "./MatchTeamComposition";

type Teams = [string[], string[]];
export type CompositionPoll = {
  revision: string;
  proposals: Teams[];
  scores: Record<string, number>;
  names: Record<string, string>;
  counts: [number, number];
  eligible: number;
  myVote: number | null;
  selected: number;
  manual: boolean;
  closed: boolean;
  canVote: boolean;
  teams: Teams;
  venue: string;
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
  const [poll, setPoll] = useState<CompositionPoll | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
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
        setPoll(result.data as CompositionPoll | null);
        setError("");
      } catch (loadError) {
        if (active && currentRequest === request.current) {
          setError(`Impossible de charger les compositions : ${errorMessage(loadError)}`);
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

  async function vote(choice: number) {
    if (!supabase || !poll || saving) return;
    mutating.current = true;
    const currentRequest = ++request.current;
    setSaving(true);
    setError("");
    try {
      const result = await supabase.rpc("vote_match_composition", {
        p_match_id: matchId, p_revision: poll.revision, p_choice: choice,
      });
      if (result.error) throw result.error;
      if (!result.data) throw new Error("Aucun résultat de vote reçu.");
      if (currentRequest === request.current) setPoll(result.data as CompositionPoll);
    } catch (voteError) {
      setError(`Impossible d’enregistrer le vote : ${errorMessage(voteError)}`);
    } finally {
      mutating.current = false;
      setSaving(false);
    }
  }

  async function saveTeams(teams: Teams) {
    if (!onSaveTeams || !poll) return false;
    mutating.current = true;
    request.current++;
    setSaving(true);
    try {
      const saved = await onSaveTeams(teams);
      if (saved) setPoll({ ...poll, teams, manual: true, closed: true });
      return saved;
    } finally {
      mutating.current = false;
      setSaving(false);
    }
  }

  if (loading) return <p role="status">Chargement des compositions…</p>;

  return (
    <section className="mt-5 space-y-4" aria-label="Propositions de composition">
      {error && <p role="alert">{error}</p>}
      {!poll ? (
        <p role="status">Les compositions ne sont pas encore disponibles.</p>
      ) : (
        <>
          {poll.manual ? (
            <MatchTeamComposition
              key={`${poll.revision}-${JSON.stringify(poll.teams)}`}
              isFull
              match={match}
              teams={poll.teams}
              playerNames={poll.names}
              onStartMatch={onStartMatch}
              onSaveTeams={onSaveTeams ? saveTeams : undefined}
            >
              <p className="mt-3 text-xs text-(--text-secondary)">
                Composition ajustée manuellement : le vote est clos.
              </p>
            </MatchTeamComposition>
          ) : (
            <>
              {poll.proposals.length === 2 ? (
                <p className="text-xs text-(--text-secondary)">
                  La composition 2 doit obtenir {Math.floor(poll.eligible / 2) + 1} voix
                  sur {poll.eligible} joueurs du club inscrits pour être retenue.
                  Sinon, la première reste retenue.
                  {poll.closed ? " Le vote est clos." : " Votre vote reste modifiable jusqu’au lancement."}
                </p>
              ) : <p className="text-xs text-(--text-secondary)">Une seule composition atteint le meilleur équilibre.</p>}
              <div className="grid gap-4 lg:grid-cols-2">
                {poll.proposals.map((teams, index) => (
                  <MatchTeamComposition
                    key={`${poll.revision}-${index}-${poll.selected === index}-${JSON.stringify(teams)}`}
                    title={`Composition ${index + 1}${poll.selected === index ? " · Retenue" : ""}`}
                    isFull
                    match={match}
                    teams={teams}
                    playerNames={poll.names}
                    onStartMatch={poll.selected === index ? onStartMatch : undefined}
                    onSaveTeams={poll.selected === index && onSaveTeams ? saveTeams : undefined}
                  >
                    {poll.proposals.length === 2 && (
                      <div className="mt-3 flex items-center justify-between gap-2">
                        <span className="text-xs text-(--text-secondary)">{poll.counts[index]} voix</span>
                        <button
                          type="button"
                          aria-pressed={poll.myVote === index}
                          disabled={saving || poll.closed || !poll.canVote}
                          className="inline-flex min-h-9 cursor-pointer items-center rounded-md border border-(--line) bg-(--bg-surface) px-2.5 text-xs font-semibold text-(--text-primary) hover:border-(--team-b-blue) disabled:cursor-not-allowed disabled:opacity-50"
                          onClick={() => void vote(index)}
                        >
                          {poll.myVote === index ? "Votre choix" : `Voter pour la composition ${index + 1}`}
                        </button>
                      </div>
                    )}
                    {poll.selected === index && onSaveTeams && !poll.closed && poll.proposals.length === 2 && (
                      <p className="mt-3 text-xs text-(--text-secondary)">
                        Un échange manuel de joueurs clôture le vote et conserve votre composition.
                      </p>
                    )}
                  </MatchTeamComposition>
                ))}
              </div>
            </>
          )}
        </>
      )}
    </section>
  );
}
