import { useRef } from "react";
import type { FormEvent } from "react";
import type { Dispatch, SetStateAction } from "react";
import type { Session } from "@supabase/supabase-js";
import type {
  MatchGoal,
  MatchSlot,
  MatchStateAction,
  OrganizationMember,
} from "../../types";
import { supabase } from "../../lib/supabase/supabase";
import { notifyMatchEvent } from "../../lib/pushNotifications/notifyMatchEvent";

type MatchSlotRow = {
  id: string;
  match_date: string;
  match_time: string;
  venue: string;
  max_players: number;
  attendees: string[];
  attendee_names?: Record<string, string>;
};

type GuestAttendeeRow = {
  guest_id: string;
  attendees: string[];
  attendee_names: Record<string, string>;
};

type LiveMatchRow = {
  status: "in_progress";
  started_at: string;
  team_a: string[];
  team_b: string[];
};

type MatchStateRow = {
  status: "in_progress" | "paused" | "finished";
  started_at: string | null;
  elapsed_seconds: number;
};

type MatchGoalRow = {
  id: string;
  scorer_id: string;
  team: number;
  elapsed_seconds: number;
  created_at: string;
};

type MatchTeamsRow = {
  team_a: string[];
  team_b: string[];
};

type MatchAttendeesRow = {
  attendees: string[];
  attendee_names: Record<string, string>;
};

function getCurrentElapsedSeconds(match: MatchSlot) {
  const elapsedSeconds = match.elapsedSeconds ?? 0;
  if (match.status !== "in_progress" || !match.startedAt) return elapsedSeconds;
  return (
    elapsedSeconds +
    Math.max(
      0,
      Math.floor((Date.now() - new Date(match.startedAt).getTime()) / 1000),
    )
  );
}

function isMatchDateTimeInPast(date: string, time: string) {
  const scheduledAt = new Date(`${date}T${time}`);
  return (
    Number.isNaN(scheduledAt.getTime()) || scheduledAt.getTime() < Date.now()
  );
}

type UseMatchActionsOptions = {
  matches: MatchSlot[];
  setMatches: Dispatch<SetStateAction<MatchSlot[]>>;
  session: Session | null;
  organizationId: string | null;
  organizationMembers: OrganizationMember[];
  currentAttendeeId: string;
  matchRegistering: boolean;
  setMatchRegistering: Dispatch<SetStateAction<boolean>>;
  venue: string;
  setVenue: Dispatch<SetStateAction<string>>;
  matchDate: string;
  matchTime: string;
  matchMaxPlayers: number;
  joinMatchOnCreate: boolean;
  setMatchSaving: Dispatch<SetStateAction<boolean>>;
  setMatchNotice: Dispatch<SetStateAction<string>>;
  setFeatureNotice: Dispatch<SetStateAction<string>>;
  setSelectedMatchId: Dispatch<SetStateAction<string>>;
  closeMatchDialog: () => void;
  showMatchesView: () => void;
};

export function useMatchActions({
  matches,
  setMatches,
  session,
  organizationId,
  organizationMembers,
  currentAttendeeId,
  matchRegistering,
  setMatchRegistering,
  venue,
  setVenue,
  matchDate,
  matchTime,
  matchMaxPlayers,
  joinMatchOnCreate,
  setMatchSaving,
  setMatchNotice,
  setFeatureNotice,
  setSelectedMatchId,
  closeMatchDialog,
  showMatchesView,
}: UseMatchActionsOptions) {
  const pendingMatchActions = useRef(new Map<string, Set<Promise<boolean>>>());
  const swappingMatches = useRef(new Set<string>());
  const finishingMatches = useRef(new Set<string>());
  const resettingMatches = useRef(new Set<string>());

  function trackMatchAction(
    matchId: string,
    action: () => Promise<boolean>,
    isSwap = false,
  ): Promise<boolean> {
    const pending = pendingMatchActions.current.get(matchId);
    if (
      finishingMatches.current.has(matchId) ||
      resettingMatches.current.has(matchId) ||
      swappingMatches.current.has(matchId) ||
      (isSwap && pending?.size)
    ) {
      setMatchNotice("Patientez pendant l’enregistrement des actions du match.");
      return Promise.resolve(false);
    }
    if (isSwap) swappingMatches.current.add(matchId);
    const actions = pending ?? new Set<Promise<boolean>>();
    pendingMatchActions.current.set(matchId, actions);
    const promise = action();
    actions.add(promise);
    const cleanup = () => {
      actions.delete(promise);
      if (!actions.size) pendingMatchActions.current.delete(matchId);
      if (isSwap) swappingMatches.current.delete(matchId);
    };
    void promise.then(cleanup, cleanup);
    return promise;
  }
  async function registerForMatch(matchId: string) {
    const matchToRegister = matches.find((match) => match.id === matchId);
    if (!matchToRegister || matchRegistering) return;
    if (matchToRegister.attendees.includes(currentAttendeeId)) return;
    if (matchToRegister.attendees.length >= matchToRegister.maxPlayers) {
      setMatchNotice(
        `Les ${matchToRegister.maxPlayers} places sont déjà prises pour ce match.`,
      );
      return;
    }
    if (supabase && session) {
      setMatchRegistering(true);
      setMatchNotice("");
      try {
        const { data, error } = await supabase.rpc("register_for_match", {
          p_match_id: matchToRegister.id,
        });
        if (error) throw error;
        const registeredAttendees = (data?.[0]?.attendees ?? []) as string[];
        if (
          matchToRegister.attendees.length < matchToRegister.maxPlayers &&
          registeredAttendees.length >= matchToRegister.maxPlayers
        ) {
          void notifyMatchEvent("match_confirmed", matchToRegister.id);
        }
        setMatches((current) =>
          current.map((match) =>
            match.id === matchToRegister.id
              ? { ...match, attendees: registeredAttendees, teams: undefined }
              : match,
          ),
        );
      } catch (error) {
        const message =
          error instanceof Error ? error.message.toLowerCase() : "";
        setMatchNotice(
          message.includes("match is full")
            ? "Désolé, la dernière place vient d’être prise. Ce match est complet."
            : `Impossible de vous inscrire : ${error instanceof Error ? error.message : "erreur inconnue"}`,
        );
      } finally {
        setMatchRegistering(false);
      }
      return;
    }

    setMatches((current) =>
      current.map((match) =>
        match.id === matchToRegister.id
          ? {
              ...match,
              attendees: [...match.attendees, currentAttendeeId],
              teams: undefined,
            }
          : match,
      ),
    );
  }

  async function removeAttendeeFromMatch(
    matchId: string,
    attendeeId: string,
  ): Promise<boolean> {
    const match = matches.find((item) => item.id === matchId);
    if (
      !match ||
      (match.status && match.status !== "scheduled") ||
      !match.attendees.includes(attendeeId)
    ) {
      return false;
    }

    const canRemoveLocally =
      attendeeId === currentAttendeeId ||
      match.createdBy === currentAttendeeId;
    if (!supabase && !canRemoveLocally) return false;

    try {
      let attendees: string[];
      let attendeeNames: Record<string, string>;
      if (supabase) {
        if (!session) throw new Error("Votre session a expiré.");
        setMatchRegistering(true);
        setMatchNotice("");
        const { data, error } = await supabase.rpc(
          "remove_match_attendee",
          {
            p_match_id: matchId,
            p_attendee_id: attendeeId,
          },
        );
        if (error) throw error;
        const row = ((data ?? []) as MatchAttendeesRow[])[0];
        if (!row) throw new Error("Supabase n’a renvoyé aucun inscrit.");
        attendees = row.attendees;
        attendeeNames = row.attendee_names;
      } else {
        attendees = match.attendees.filter((id) => id !== attendeeId);
        attendeeNames = { ...(match.attendeeNames ?? {}) };
        delete attendeeNames[attendeeId];
      }

      setMatches((current) =>
        current.map((item) =>
          item.id === matchId
            ? {
                ...item,
                attendees,
                attendeeNames,
                teams: undefined,
              }
            : item,
        ),
      );
      setMatchNotice("");
      return true;
    } catch (error) {
      setMatchNotice(
        `Impossible de retirer ce joueur : ${error instanceof Error ? error.message : "erreur inconnue"}`,
      );
      return false;
    } finally {
      if (supabase) setMatchRegistering(false);
    }
  }

  async function addPlayerToMatch(
    matchId: string,
    playerId: string,
  ): Promise<boolean> {
    const match = matches.find((item) => item.id === matchId);
    if (matchRegistering) return false;
    if (!match) {
      setMatchNotice("Impossible d’inscrire ce joueur : match introuvable.");
      return false;
    }
    if (match.status && match.status !== "scheduled") {
      setMatchNotice("Les inscriptions sont fermées pour ce match.");
      return false;
    }
    const player = organizationMembers.find(
      (member) => member.user_id === playerId,
    );
    if (!player) {
      setMatchNotice("Ce joueur ne fait pas partie de l’effectif du club.");
      return false;
    }
    if (match.attendees.includes(playerId)) {
      setMatchNotice("Ce joueur est déjà inscrit à ce match.");
      return false;
    }
    if (match.attendees.length >= match.maxPlayers) {
      setMatchNotice("Ce match est complet.");
      return false;
    }

    setMatchRegistering(true);
    setMatchNotice("");
    try {
      let attendees: string[];
      let attendeeNames: Record<string, string>;
      if (supabase) {
        if (!session) throw new Error("Votre session a expiré.");
        const { data, error } = await supabase.rpc("add_player_to_match", {
          p_match_id: matchId,
          p_player_id: playerId,
        });
        if (error) {
          const message = error.message.toLowerCase();
          throw new Error(
            message.includes("match is full")
              ? "Ce match est complet."
              : message.includes("player is already registered")
                ? "Ce joueur est déjà inscrit à ce match."
                : message.includes("player must belong to the club roster")
                  ? "Ce joueur ne fait plus partie de l’effectif du club."
                  : message.includes("match is not open")
                    ? "Les inscriptions sont fermées pour ce match."
                    : error.message,
          );
        }
        const row = ((data ?? []) as MatchAttendeesRow[])[0];
        if (
          !row ||
          !Array.isArray(row.attendees) ||
          !row.attendees.includes(playerId) ||
          !row.attendee_names ||
          typeof row.attendee_names !== "object" ||
          Array.isArray(row.attendee_names)
        ) {
          throw new Error("Supabase n’a pas confirmé l’inscription du joueur.");
        }
        attendees = row.attendees;
        attendeeNames = row.attendee_names;
      } else {
        attendees = [...match.attendees, playerId];
        attendeeNames = { ...(match.attendeeNames ?? {}) };
        if (player.is_guest) attendeeNames[playerId] = player.display_name;
      }

      setMatches((current) =>
        current.map((item) =>
          item.id === matchId
            ? { ...item, attendees, attendeeNames, teams: undefined }
            : item,
        ),
      );
      if (
        supabase &&
        match.attendees.length < match.maxPlayers &&
        attendees.length >= match.maxPlayers
      ) {
        void notifyMatchEvent("match_confirmed", matchId);
      }
      return true;
    } catch (error) {
      setMatchNotice(
        `Impossible d’inscrire ce joueur : ${error instanceof Error ? error.message : "erreur inconnue"}`,
      );
      return false;
    } finally {
      setMatchRegistering(false);
    }
  }

  async function addGuestToMatch(matchId: string, guestName: string) {
    const match = matches.find((item) => item.id === matchId);
    const cleanName = guestName.trim();
    if (!match || matchRegistering || !cleanName) return;
    if (match.attendees.length >= match.maxPlayers) {
      setMatchNotice("Ce match est complet.");
      return;
    }

    setMatchRegistering(true);
    setMatchNotice("");
    try {
      let attendeeId: string;
      let attendeeNames = { ...(match.attendeeNames ?? {}) };
      if (supabase && session) {
        const { data, error } = await supabase.rpc("add_guest_to_match", {
          p_match_id: matchId,
          p_guest_name: cleanName,
        });
        if (error) throw error;
        const row = ((data ?? []) as GuestAttendeeRow[])[0];
        if (!row) throw new Error("Supabase n’a renvoyé aucun invité ajouté.");
        attendeeId = row.guest_id;
        attendeeNames = row.attendee_names;
        if (
          match.attendees.length < match.maxPlayers &&
          row.attendees.length >= match.maxPlayers
        ) {
          void notifyMatchEvent("match_confirmed", matchId);
        }
        setMatches((current) =>
          current.map((item) =>
            item.id === matchId
              ? {
                  ...item,
                  attendees: row.attendees,
                  attendeeNames,
                  teams: undefined,
                }
              : item,
          ),
        );
      } else {
        attendeeId = crypto.randomUUID();
        attendeeNames[attendeeId] = cleanName;
        setMatches((current) =>
          current.map((item) =>
            item.id === matchId
              ? {
                  ...item,
                  attendees: [...item.attendees, attendeeId],
                  attendeeNames,
                  teams: undefined,
                }
              : item,
          ),
        );
      }
    } catch (error) {
      setMatchNotice(
        `Impossible d’inscrire cet ami : ${error instanceof Error ? error.message : "erreur inconnue"}`,
      );
    } finally {
      setMatchRegistering(false);
    }
  }

  async function createMatch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!venue.trim()) return;
    if (isMatchDateTimeInPast(matchDate, matchTime)) {
      setFeatureNotice(
        "La date et l’heure du créneau doivent être dans le futur.",
      );
      return;
    }

    if (supabase && session) {
      if (!organizationId) {
        setFeatureNotice(
          "Créez ou rejoignez un club avant d’ajouter un match dans Supabase.",
        );
        return;
      }

      setMatchSaving(true);
      setFeatureNotice("");
      try {
        const { data, error } = await supabase.rpc("create_match_slot", {
          p_organization_id: organizationId,
          p_match_date: matchDate,
          p_match_time: matchTime,
          p_venue: venue.trim(),
          p_max_players: matchMaxPlayers,
          p_register_creator: joinMatchOnCreate,
        });
        if (error) throw error;
        const row = ((data ?? []) as MatchSlotRow[])[0];
        if (!row) throw new Error("Supabase n’a renvoyé aucun créneau créé.");

        const match: MatchSlot = {
          id: row.id,
          createdBy: session.user.id,
          date: row.match_date,
          time: row.match_time,
          venue: row.venue,
          maxPlayers: row.max_players,
          attendees: row.attendees ?? [],
        };
        void notifyMatchEvent("new_match", match.id);
        setMatches((current) =>
          [...current, match].sort((a, b) =>
            `${a.date}${a.time}`.localeCompare(`${b.date}${b.time}`),
          ),
        );
        setSelectedMatchId(match.id);
        setVenue("");
        setMatchNotice("");
        closeMatchDialog();
        showMatchesView();
      } catch (error) {
        setFeatureNotice(
          `Impossible d’ajouter le match dans Supabase : ${error instanceof Error ? error.message : "erreur inconnue"}`,
        );
      } finally {
        setMatchSaving(false);
      }
      return;
    }

    const match: MatchSlot = {
      id: crypto.randomUUID(),
      createdBy: currentAttendeeId,
      date: matchDate,
      time: matchTime,
      venue: venue.trim(),
      maxPlayers: matchMaxPlayers,
      attendees: joinMatchOnCreate ? [currentAttendeeId] : [],
    };
    setMatches((current) =>
      [...current, match].sort((a, b) =>
        `${a.date}${a.time}`.localeCompare(`${b.date}${b.time}`),
      ),
    );
    setSelectedMatchId(match.id);
    setVenue("");
    closeMatchDialog();
    showMatchesView();
  }

  async function updateMatch(
    matchId: string,
    event: FormEvent<HTMLFormElement>,
  ) {
    event.preventDefault();
    const match = matches.find((item) => item.id === matchId);
    if (!match || match.createdBy !== currentAttendeeId) return;
    if (match.status && match.status !== "scheduled") return;
    if (!venue.trim()) return;
    if (isMatchDateTimeInPast(matchDate, matchTime)) {
      setFeatureNotice(
        "La date et l’heure du créneau doivent être dans le futur.",
      );
      return;
    }
    if (matchMaxPlayers < match.attendees.length) {
      setFeatureNotice(
        `Le nombre de places ne peut pas être inférieur aux ${match.attendees.length} joueurs déjà inscrits.`,
      );
      return;
    }

    setMatchSaving(true);
    setFeatureNotice("");
    try {
      if (supabase && session) {
        const { error } = await supabase.rpc("update_match_slot", {
          p_match_id: matchId,
          p_match_date: matchDate,
          p_match_time: matchTime,
          p_venue: venue.trim(),
          p_max_players: matchMaxPlayers,
        });
        if (error) throw error;
        const becameFull =
          match.attendees.length < match.maxPlayers &&
          match.attendees.length >= matchMaxPlayers;
        const hasChanges =
          match.date !== matchDate ||
          match.time !== matchTime ||
          match.venue !== venue.trim() ||
          match.maxPlayers !== matchMaxPlayers;
        if (becameFull) {
          void notifyMatchEvent("match_confirmed", matchId);
        } else if (hasChanges) {
          void notifyMatchEvent("match_updated", matchId);
        }
        if (matchMaxPlayers > match.maxPlayers) {
          void notifyMatchEvent("spot_available", matchId, match.maxPlayers);
        }
      }

      setMatches((current) =>
        current
          .map((item) =>
            item.id === matchId
              ? {
                  ...item,
                  date: matchDate,
                  time: matchTime,
                  venue: venue.trim(),
                  maxPlayers: matchMaxPlayers,
                }
              : item,
          )
          .sort((first, second) =>
            `${first.date}${first.time}`.localeCompare(
              `${second.date}${second.time}`,
            ),
          ),
      );
      setSelectedMatchId(matchId);
      setMatchNotice("");
      closeMatchDialog();
      showMatchesView();
    } catch (error) {
      setFeatureNotice(
        `Impossible de modifier le créneau : ${error instanceof Error ? error.message : "erreur inconnue"}`,
      );
    } finally {
      setMatchSaving(false);
    }
  }

  async function cancelMatch(matchId: string): Promise<boolean> {
    const match = matches.find((item) => item.id === matchId);
    if (
      !match ||
      match.createdBy !== currentAttendeeId ||
      (match.status && match.status !== "scheduled")
    ) {
      return false;
    }

    try {
      if (supabase && session) {
        const { error } = await supabase.rpc("cancel_match_slot", {
          p_match_id: matchId,
        });
        if (error) throw error;
        void notifyMatchEvent("match_cancelled", matchId);
      }
      setMatches((current) => current.filter((item) => item.id !== matchId));
      setSelectedMatchId("");
      setMatchNotice("");
      return true;
    } catch (error) {
      setMatchNotice(
        `Impossible d’annuler le match : ${error instanceof Error ? error.message : "erreur inconnue"}`,
      );
      return false;
    }
  }

  async function startMatch(
    matchId: string,
    teams: [string[], string[]],
  ): Promise<boolean> {
    const match = matches.find((item) => item.id === matchId);
    if (!match || (match.status && match.status !== "scheduled")) return false;
    if (match.attendees.length < match.maxPlayers) {
      setMatchNotice("Le match doit être complet pour pouvoir être lancé.");
      return false;
    }

    try {
      let startedAt = new Date().toISOString();
      let savedTeams = teams;
      if (supabase && !session) throw new Error("Votre session a expiré.");
      if (supabase) {
        const { data, error } = await supabase.rpc("start_match", {
          p_match_id: matchId,
          p_team_a: teams[0],
          p_team_b: teams[1],
        });
        if (error) throw new Error(error.message);
        const row = ((data ?? []) as LiveMatchRow[])[0];
        if (!row) throw new Error("Supabase n’a renvoyé aucun match lancé.");
        startedAt = row.started_at;
        savedTeams = [row.team_a, row.team_b];
      }
      setMatches((current) =>
        current.map((item) =>
          item.id === matchId
            ? {
                ...item,
                status: "in_progress",
                startedAt,
                elapsedSeconds: 0,
                teams: savedTeams,
                goals: item.goals ?? [],
              }
            : item,
        ),
      );
      setMatchNotice("");
      return true;
    } catch (error) {
      setMatchNotice(
        `Impossible de lancer le match : ${error instanceof Error ? error.message : "erreur inconnue"}`,
      );
      return false;
    }
  }

  async function saveScheduledMatchTeams(
    matchId: string,
    teams: [string[], string[]],
  ): Promise<boolean> {
    const match = matches.find((item) => item.id === matchId);
    if (
      !match ||
      (match.status && match.status !== "scheduled") ||
      match.attendees.length < match.maxPlayers
    ) {
      setMatchNotice(
        "Seule la composition d’un match complet programmé peut être modifiée.",
      );
      return false;
    }

    const teamIds = [...teams[0], ...teams[1]];
    if (
      teamIds.length !== match.attendees.length ||
      new Set(teamIds).size !== teamIds.length ||
      match.attendees.some((attendeeId) => !teamIds.includes(attendeeId))
    ) {
      setMatchNotice(
        "La composition doit contenir chaque joueur inscrit une seule fois.",
      );
      return false;
    }

    if (supabase && !session) {
      setMatchNotice(
        "Votre session a expiré. Reconnectez-vous pour enregistrer la composition.",
      );
      return false;
    }

    try {
      let savedTeams = teams;
      if (supabase) {
        const { data, error } = await supabase.rpc(
          "save_scheduled_match_teams",
          {
            p_match_id: matchId,
            p_team_a: teams[0],
            p_team_b: teams[1],
          },
        );
        if (error) throw error;
        const row = ((data ?? []) as MatchTeamsRow[])[0];
        if (!row)
          throw new Error("Supabase n’a renvoyé aucune équipe enregistrée.");
        savedTeams = [row.team_a, row.team_b];
      }

      setMatches((current) =>
        current.map((item) =>
          item.id === matchId ? { ...item, teams: savedTeams } : item,
        ),
      );
      setMatchNotice("");
      return true;
    } catch (error) {
      setMatchNotice(
        `Impossible d’enregistrer la composition : ${error instanceof Error ? error.message : "erreur inconnue"}`,
      );
      return false;
    }
  }

  async function setMatchState(
    matchId: string,
    action: MatchStateAction,
  ): Promise<boolean> {
    if (action !== "finish") {
      if (finishingMatches.current.has(matchId)) {
        setMatchNotice("La clôture du match est en cours.");
        return false;
      }
      return trackMatchAction(matchId, () => updateMatchState(matchId, action));
    }
    if (resettingMatches.current.has(matchId)) {
      setMatchNotice("La réinitialisation du match est en cours.");
      return false;
    }
    if (finishingMatches.current.has(matchId)) return false;
    finishingMatches.current.add(matchId);
    try {
      const results = await Promise.all(pendingMatchActions.current.get(matchId) ?? []);
      if (results.some((success) => !success)) {
        setMatchNotice("Une action n’a pas été enregistrée. Vérifiez le match avant de le terminer.");
        return false;
      }
      return await updateMatchState(matchId, action);
    } finally {
      finishingMatches.current.delete(matchId);
    }
  }

  async function updateMatchState(
    matchId: string,
    action: MatchStateAction,
  ): Promise<boolean> {
    const match = matches.find((item) => item.id === matchId);
    const allowed =
      (action === "pause" && match?.status === "in_progress") ||
      (action === "resume" && match?.status === "paused") ||
      (action === "finish" &&
        (match?.status === "in_progress" || match?.status === "paused"));
    if (!match || !allowed) return false;

    try {
      let status: MatchSlot["status"];
      let startedAt: string | undefined;
      let elapsedSeconds = getCurrentElapsedSeconds(match);

      if (supabase && !session) throw new Error("Votre session a expiré.");
      if (supabase) {
        const { data, error } = await supabase.rpc("set_match_state", {
          p_match_id: matchId,
          p_action: action,
        });
        if (error) throw new Error(error.message);
        const row = ((data ?? []) as MatchStateRow[])[0];
        if (!row) throw new Error("Supabase n’a renvoyé aucun état de match.");
        status = row.status;
        startedAt = row.started_at ?? undefined;
        elapsedSeconds = row.elapsed_seconds;
      } else if (action === "pause") {
        status = "paused";
      } else if (action === "resume") {
        status = "in_progress";
        startedAt = new Date().toISOString();
      } else {
        status = "finished";
      }

      setMatches((current) =>
        current.map((item) =>
          item.id === matchId
            ? { ...item, status, startedAt, elapsedSeconds }
            : item,
        ),
      );
      setMatchNotice("");
      return true;
    } catch (error) {
      setMatchNotice(
        `Impossible de mettre à jour le match : ${error instanceof Error ? error.message : "erreur inconnue"}`,
      );
      return false;
    }
  }

  async function resetMatch(matchId: string): Promise<boolean> {
    if (
      finishingMatches.current.has(matchId) ||
      resettingMatches.current.has(matchId) ||
      pendingMatchActions.current.get(matchId)?.size
    ) {
      setMatchNotice("Patientez pendant l’enregistrement des actions du match.");
      return false;
    }
    const match = matches.find((item) => item.id === matchId);
    if (
      !match ||
      (match.status !== "in_progress" && match.status !== "paused")
    ) {
      return false;
    }

    resettingMatches.current.add(matchId);
    try {
      if (supabase) {
        if (!session) throw new Error("Votre session a expiré.");
        const { error } = await supabase.rpc("reset_live_match", {
          p_match_id: matchId,
        });
        if (error) throw error;
      }

      setMatches((current) =>
        current.map((item) =>
          item.id === matchId
            ? {
                ...item,
                status: "scheduled",
                startedAt: undefined,
                elapsedSeconds: 0,
                goals: [],
              }
            : item,
        ),
      );
      setMatchNotice("");
      return true;
    } catch (error) {
      setMatchNotice(
        `Impossible de réinitialiser le match : ${error instanceof Error ? error.message : "erreur inconnue"}`,
      );
      return false;
    } finally {
      resettingMatches.current.delete(matchId);
    }
  }

  async function recordGoal(matchId: string, scorerId: string): Promise<boolean> {
    const match = matches.find((item) => item.id === matchId);
    const teamIndex = match?.teams?.findIndex((team) =>
      team.includes(scorerId),
    );
    if (
      !match ||
      (match.status !== "in_progress" && match.status !== "paused") ||
      (match.status === "in_progress" && !match.startedAt) ||
      (teamIndex !== 0 && teamIndex !== 1)
    ) {
      return false;
    }

    const client = supabase;
    const optimisticGoal: MatchGoal = {
      id: crypto.randomUUID(),
      scorerId,
      team: teamIndex,
      elapsedSeconds: getCurrentElapsedSeconds(match),
      createdAt: new Date().toISOString(),
      undoable: true,
      pending: Boolean(client),
    };

    try {
      if (client && !session) throw new Error("Votre session a expiré.");
      setMatchNotice("");
      setMatches((current) =>
        current.map((item) =>
          item.id === matchId
            ? {
                ...item,
                goals: [
                  ...(item.goals ?? []).map((goal) =>
                    client ? goal : { ...goal, undoable: false },
                  ),
                  optimisticGoal,
                ],
              }
            : item,
        ),
      );
      if (client) {
        const { data, error } = await client.rpc("record_match_goal", {
          p_match_id: matchId,
          p_scorer_id: scorerId,
        });
        if (error) throw new Error(error.message);
        const row = ((data ?? []) as MatchGoalRow[])[0];
        if (!row) throw new Error("Supabase n’a renvoyé aucun but ajouté.");
        const savedGoal: MatchGoal = {
          id: row.id,
          scorerId: row.scorer_id,
          team: row.team === 0 ? 0 : 1,
          elapsedSeconds: row.elapsed_seconds,
          createdAt: row.created_at,
          undoable: true,
        };
        setMatches((current) =>
          current.map((item) => {
            if (item.id !== matchId) return item;
            const goals = item.goals ?? [];
            const addedIndex = goals.findIndex((goal) => goal.id === optimisticGoal.id);
            if (addedIndex < 0) return item;
            const hasLaterConfirmedGoal = goals
              .slice(addedIndex + 1)
              .some((goal) => !goal.pending);
            return {
              ...item,
              goals: goals.map((goal, index) =>
                index === addedIndex
                  ? { ...savedGoal, undoable: !hasLaterConfirmedGoal }
                  : index < addedIndex ? { ...goal, undoable: false } : goal,
              ),
            };
          }),
        );
      }
      return true;
    } catch (error) {
      setMatches((current) =>
        current.map((item) =>
          item.id === matchId
            ? { ...item, goals: item.goals?.filter((goal) => goal.id !== optimisticGoal.id) }
            : item,
        ),
      );
      setMatchNotice(
        `Impossible d’ajouter le but : ${error instanceof Error ? error.message : "erreur inconnue"}`,
      );
      return false;
    }
  }

  async function removeGoal(matchId: string, goalId: string): Promise<boolean> {
    const match = matches.find((item) => item.id === matchId);
    if (
      !match ||
      (match.status !== "in_progress" && match.status !== "paused") ||
      !(match.goals ?? []).some((goal) => goal.id === goalId && !goal.pending)
    ) {
      return false;
    }

    try {
      if (supabase) {
        if (!session) throw new Error("Votre session a expiré.");
        const { error } = await supabase.rpc("remove_match_goal", {
          p_match_id: matchId,
          p_goal_id: goalId,
        });
        if (error) throw error;
      }
      setMatches((current) =>
        current.map((item) =>
          item.id === matchId
            ? {
                ...item,
                goals: (item.goals ?? []).filter((goal) => goal.id !== goalId),
              }
            : item,
        ),
      );
      setMatchNotice("");
      return true;
    } catch (error) {
      setMatchNotice(
        `Impossible d’annuler le but : ${error instanceof Error ? error.message : "erreur inconnue"}`,
      );
      return false;
    }
  }

  async function swapPlayers(
    matchId: string,
    redPlayerId: string,
    bluePlayerId: string,
  ): Promise<boolean> {
    const match = matches.find((item) => item.id === matchId);
    if (
      (match?.status !== "in_progress" && match?.status !== "paused") ||
      !match.teams
    )
      return false;
    if (
      !match.teams[0].includes(redPlayerId) ||
      !match.teams[1].includes(bluePlayerId) ||
      redPlayerId === bluePlayerId
    )
      return false;

    try {
      let nextTeams: [string[], string[]];
      if (supabase && !session) throw new Error("Votre session a expiré.");
      if (supabase) {
        const { data, error } = await supabase.rpc("swap_match_teams", {
          p_match_id: matchId,
          p_red_player_id: redPlayerId,
          p_blue_player_id: bluePlayerId,
        });
        if (error) throw new Error(error.message);
        const row = ((data ?? []) as MatchTeamsRow[])[0];
        if (!row)
          throw new Error("Supabase n’a renvoyé aucune équipe mise à jour.");
        nextTeams = [row.team_a, row.team_b];
      } else {
        nextTeams = [[...match.teams[0]], [...match.teams[1]]];
        const redIndex = nextTeams[0].indexOf(redPlayerId);
        const blueIndex = nextTeams[1].indexOf(bluePlayerId);
        nextTeams[0][redIndex] = bluePlayerId;
        nextTeams[1][blueIndex] = redPlayerId;
      }
      setMatches((current) =>
        current.map((item) =>
          item.id === matchId ? { ...item, teams: nextTeams } : item,
        ),
      );
      setMatchNotice("");
      return true;
    } catch (error) {
      setMatchNotice(
        `Impossible d’échanger les joueurs : ${error instanceof Error ? error.message : "erreur inconnue"}`,
      );
      return false;
    }
  }

  return {
    registerForMatch,
    addPlayerToMatch,
    addGuestToMatch,
    createMatch,
    updateMatch,
    cancelMatch,
    removeAttendeeFromMatch,
    startMatch,
    saveScheduledMatchTeams,
    setMatchState,
    resetMatch,
    recordGoal: (matchId: string, scorerId: string) =>
      trackMatchAction(matchId, () => recordGoal(matchId, scorerId)),
    removeGoal: (matchId: string, goalId: string) =>
      trackMatchAction(matchId, () => removeGoal(matchId, goalId)),
    swapPlayers: (matchId: string, redPlayerId: string, bluePlayerId: string) =>
      trackMatchAction(matchId, () => swapPlayers(matchId, redPlayerId, bluePlayerId), true),
  };
}
