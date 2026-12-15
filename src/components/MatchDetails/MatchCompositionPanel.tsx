import { useEffect, useId, useRef, useState } from "react";
import { RefreshCw } from "lucide-react";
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
  const [regenerationTeams, setRegenerationTeams] = useState<Teams | null>(null);
  const confirmation = useRef<HTMLDialogElement>(null);
  const cancelButton = useRef<HTMLButtonElement>(null);
  const confirmationId = useId();
  const request = useRef(0);
  const mutating = useRef(false);
  const matchId = match.id;

  useEffect(() => {
    if (!regenerationTeams) return;
    const dialog = confirmation.current;
    if (!dialog) return;
    dialog.showModal();
    cancelButton.current?.focus();
    return () => dialog.close();
  }, [regenerationTeams]);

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
    if (!supabase || !regenerationTeams || mutating.current) return;
    setRegenerationTeams(null);
    mutating.current = true;
    request.current++;
    setIsRegenerating(true);
    setError("");
    try {
      const { data, error: regenerateError } = await supabase.rpc("regenerate_match_composition", {
        p_match_id: matchId,
        p_team_a: regenerationTeams[0],
        p_team_b: regenerationTeams[1],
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
          onRegenerate={composition.canRegenerate ? () => setRegenerationTeams(composition.teams) : undefined}
          isRegenerating={isRegenerating}
        />
      )}
      {regenerationTeams && (
        <dialog
          ref={confirmation}
          role="alertdialog"
          aria-labelledby={`${confirmationId}-title`}
          aria-describedby={`${confirmationId}-description`}
          className="fixed inset-0 m-auto max-h-[calc(100dvh_-_2rem)] w-[calc(100%_-_2rem)] max-w-sm overflow-y-auto rounded-xl border border-(--line) bg-(--bg-elevated) p-6 text-(--text-primary) shadow-2xl backdrop:bg-black/70"
          onCancel={() => setRegenerationTeams(null)}
          onKeyDown={(event) => {
            if (event.key === "Escape") event.stopPropagation();
          }}
        >
          <span className="mb-4 grid size-11 place-items-center rounded-lg bg-(--team-b-blue)/15 text-(--team-b-blue)" aria-hidden="true">
            <RefreshCw size={22} />
          </span>
          <h2 className="m-0 text-lg font-bold" id={`${confirmationId}-title`}>
            Régénérer la composition ?
          </h2>
          <p className="mt-3 text-sm leading-relaxed text-(--text-secondary)" id={`${confirmationId}-description`}>
            Une autre répartition équilibrée remplacera les équipes actuelles.
            Les éventuels échanges manuels seront perdus.
          </p>
          <div className="mt-6 flex flex-wrap justify-end gap-3">
            <button
              ref={cancelButton}
              className="min-h-11 cursor-pointer rounded-md border border-(--line) bg-(--bg-surface) px-4 text-sm font-semibold hover:border-(--team-b-blue)"
              onClick={() => setRegenerationTeams(null)}
              type="button"
            >
              Annuler
            </button>
            <button
              className="inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-md border-0 bg-(--team-b-blue) px-4 text-sm font-bold text-(--bg-main) hover:brightness-110"
              onClick={() => void regenerate()}
              type="button"
            >
              <RefreshCw size={15} aria-hidden="true" />
              Oui, régénérer
            </button>
          </div>
        </dialog>
      )}
    </>
  );
}
