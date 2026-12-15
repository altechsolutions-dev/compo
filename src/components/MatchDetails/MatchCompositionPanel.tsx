import { useEffect, useRef, useState } from "react";
import { supabase } from "../../lib/supabase/supabase";
import type { MatchSlot } from "../../types";
import { MatchTeamComposition } from "./MatchTeamComposition";
import { MatchTeamHeading } from "./MatchTeamDisplay";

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
  guestToken,
  canManageGuestLinks = false,
  onSaveTeams,
  onStartMatch,
}: {
  match?: MatchSlot;
  guestToken?: string;
  canManageGuestLinks?: boolean;
  onSaveTeams?: (teams: Teams) => Promise<boolean>;
  onStartMatch?: (teams: Teams) => void;
}) {
  const [poll, setPoll] = useState<CompositionPoll | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [guestLinks, setGuestLinks] = useState<{
    revision: string;
    urls: Record<string, string>;
  }>({ revision: "", urls: {} });
  const request = useRef(0);
  const mutating = useRef(false);
  const matchId = match?.id;

  useEffect(() => {
    let active = true;
    const requestState = request;
    async function refresh() {
      if (!supabase || mutating.current) return;
      const currentRequest = ++request.current;
      try {
        const result = guestToken
          ? await supabase.rpc("guest_match_composition", { p_token: guestToken })
          : await supabase.rpc("get_match_composition", { p_match_id: matchId });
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
  }, [matchId, guestToken]);

  async function vote(choice: number) {
    if (!supabase || !poll || saving) return;
    mutating.current = true;
    const currentRequest = ++request.current;
    setSaving(true);
    setError("");
    try {
      const result = guestToken
        ? await supabase.rpc("guest_match_composition", {
            p_token: guestToken, p_revision: poll.revision, p_choice: choice,
          })
        : await supabase.rpc("vote_match_composition", {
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

  async function createGuestLink(voterId: string) {
    if (!supabase || !matchId || !poll || saving) return;
    setSaving(true);
    setError("");
    try {
      const token = Array.from(crypto.getRandomValues(new Uint8Array(32)),
        (byte) => byte.toString(16).padStart(2, "0")).join("");
      const { error: linkError } = await supabase.rpc("create_composition_guest_link", {
        p_match_id: matchId, p_voter_id: voterId, p_token: token,
      });
      if (linkError) throw linkError;
      const url = new URL("/vote", window.location.origin);
      url.searchParams.set("composition", token);
      setGuestLinks((current) => ({
        revision: poll.revision,
        urls: {
          ...(current.revision === poll.revision ? current.urls : {}),
          [voterId]: url.toString(),
        },
      }));
    } catch (linkError) {
      setError(`Impossible de créer le lien : ${errorMessage(linkError)}`);
    } finally {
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
          <h3 className="text-lg font-bold">Composition du match{guestToken ? ` · ${poll.venue}` : ""}</h3>
          {poll.manual ? (
            <p>Composition ajustée manuellement : le vote est clos.</p>
          ) : poll.proposals.length === 2 ? (
            <p className="text-sm text-(--text-secondary)">
              La composition 2 doit obtenir {Math.floor(poll.eligible / 2) + 1} voix
              sur {poll.eligible} inscrits pour être retenue. Sinon, la première reste retenue.
              {poll.closed ? " Le vote est clos." : " Votre vote reste modifiable jusqu’au lancement."}
            </p>
          ) : <p>Une seule composition atteint le meilleur équilibre.</p>}
          <div className="grid gap-4 lg:grid-cols-2">
            {poll.proposals.map((teams, index) => (
              <section key={index} className="rounded-md border border-(--line) p-4">
                <h4 className="mb-3 font-bold">
                  Composition {index + 1}
                  {!poll.manual && poll.selected === index ? " · Retenue" : ""}
                </h4>
                <div className="grid grid-cols-2 gap-3">
                  {teams.map((team, teamIndex) => {
                    const total = team.reduce((sum, id) => sum + poll.scores[id], 0);
                    return (
                      <div key={teamIndex}>
                        <MatchTeamHeading teamIndex={teamIndex === 0 ? 0 : 1} />
                        <ul className="space-y-1 text-sm">
                          {team.map((id) => (
                            <li key={id}>{poll.names[id]} · {poll.scores[id]}</li>
                          ))}
                        </ul>
                        <p className="mt-2 text-xs">
                          Total : {total} · Moyenne : {(total / team.length).toLocaleString("fr-FR", { maximumFractionDigits: 2 })}
                        </p>
                      </div>
                    );
                  })}
                </div>
                {poll.proposals.length === 2 && (
                  <div className="mt-3 flex items-center justify-between gap-2">
                    <span>{poll.counts[index]} voix</span>
                    <button
                      type="button"
                      aria-pressed={poll.myVote === index}
                      disabled={saving || poll.closed || !poll.canVote}
                      className="rounded-md border border-(--line) px-3 py-2 text-sm disabled:opacity-50"
                      onClick={() => void vote(index)}
                    >
                      {poll.myVote === index ? "Votre choix" : `Voter pour la composition ${index + 1}`}
                    </button>
                  </div>
                )}
              </section>
            ))}
          </div>
          {canManageGuestLinks && match && !poll.closed && poll.proposals.length === 2 && (
            <div className="space-y-2 text-sm">
              <h4 className="font-bold">Liens personnels des invités</h4>
              <p>Chaque lien permet de voter pour un seul invité. Un nouveau lien remplace le précédent.</p>
              {Object.entries(match.attendeeNames ?? {}).map(([id, name]) => (
                <div key={id} className="flex flex-wrap items-center gap-2">
                  <button type="button" disabled={saving} onClick={() => void createGuestLink(id)}>
                    Créer le lien pour {name}
                  </button>
                  {guestLinks.revision === poll.revision && guestLinks.urls[id] && (
                    <a className="break-all underline" href={guestLinks.urls[id]}>{guestLinks.urls[id]}</a>
                  )}
                </div>
              ))}
            </div>
          )}
          {match && (
            <>
              {onSaveTeams && !poll.closed && poll.proposals.length === 2 && (
                <p className="text-sm text-(--text-secondary)">
                  Un échange manuel de joueurs clôture le vote et conserve votre composition.
                </p>
              )}
              <MatchTeamComposition
                key={`${poll.revision}-${JSON.stringify(poll.teams)}`}
                isFull
                match={match}
                teams={poll.teams}
                playerNames={poll.names}
                onStartMatch={onStartMatch}
                onSaveTeams={onSaveTeams ? async (teams) => {
                  mutating.current = true;
                  request.current++;
                  setSaving(true);
                  try {
                    const saved = await onSaveTeams(teams);
                    if (saved) {
                      setPoll({ ...poll, teams, manual: true, closed: true });
                    }
                    return saved;
                  } finally {
                    mutating.current = false;
                    setSaving(false);
                  }
                } : undefined}
              />
            </>
          )}
        </>
      )}
    </section>
  );
}
