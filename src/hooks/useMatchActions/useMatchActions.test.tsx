import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Session } from "@supabase/supabase-js";
import type { MatchSlot, OrganizationMember } from "../../types";
import { currentPlayerId } from "../../data/currentPlayerId/currentPlayerId";
import { useMatchActions } from "./useMatchActions";

const { rpc, notifyMatchEvent, supabaseState } = vi.hoisted(() => ({
  rpc: vi.fn(),
  notifyMatchEvent: vi.fn(),
  supabaseState: { current: null as { rpc: typeof vi.fn } | null },
}));

vi.mock("../../lib/supabase/supabase", () => ({
  get supabase() {
    return supabaseState.current;
  },
}));
vi.mock("../../lib/pushNotifications/notifyMatchEvent", () => ({
  notifyMatchEvent,
}));

function setup(
  matches: MatchSlot[],
  overrides: Partial<{
    matchDate: string;
    matchTime: string;
    matchMaxPlayers: number;
    session: Session | null;
    organizationMembers: OrganizationMember[];
  }> = {},
) {
  let currentMatches = matches;
  const setMatches = vi.fn(
    (update: MatchSlot[] | ((current: MatchSlot[]) => MatchSlot[])) => {
      currentMatches =
        typeof update === "function" ? update(currentMatches) : update;
    },
  );
  const props = {
    matches,
    setMatches,
    session: null,
    organizationId: null,
    organizationMembers: [
      { user_id: currentPlayerId, display_name: "Alex", role: "owner" as const },
      { user_id: "player-2", display_name: "Sam", role: "member" as const },
      { user_id: "player-3", display_name: "Lou", role: "member" as const },
    ],
    currentAttendeeId: currentPlayerId,
    matchRegistering: false,
    setMatchRegistering: vi.fn(),
    venue: "Stade municipal",
    setVenue: vi.fn(),
    matchDate: "2030-06-15",
    matchTime: "19:30",
    matchMaxPlayers: 10,
    joinMatchOnCreate: true,
    setMatchSaving: vi.fn(),
    setMatchNotice: vi.fn(),
    setFeatureNotice: vi.fn(),
    setSelectedMatchId: vi.fn(),
    closeMatchDialog: vi.fn(),
    showMatchesView: vi.fn(),
    ...overrides,
  };
  const hook = renderHook(() =>
    useMatchActions({ ...props, matches: currentMatches }),
  );
  return {
    ...hook,
    rerenderMatches: () => hook.rerender(),
    props,
    getMatches: () => currentMatches,
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve: (value: T) => resolve(value) };
}

describe("buts optimistes", () => {
  const match: MatchSlot = {
    id: "match-live", date: "2030-06-15", time: "19:30", venue: "Terrain",
    maxPlayers: 2, attendees: ["alex", "sam"], status: "in_progress",
    startedAt: new Date().toISOString(), teams: [["alex"], ["sam"]], goals: [],
  };
  const savedGoal = {
    id: "server-goal", scorer_id: "alex", team: 0,
    elapsed_seconds: 42, created_at: new Date().toISOString(),
  };
  type GoalResponse = { data: typeof savedGoal[] | null; error: Error | null };
  const session = { user: { id: "alex" } } as Session;

  beforeEach(() => {
    vi.clearAllMocks();
    supabaseState.current = { rpc };
    rpc.mockResolvedValue({ data: [], error: null });
  });

  it("affiche le but avant la réponse puis remplace son identifiant sans doubler le score", async () => {
    const request = deferred<GoalResponse>();
    rpc.mockReturnValueOnce(request.promise);
    const { result, getMatches, rerenderMatches } = setup([match], { session });
    const pending = result.current.recordGoal(match.id, "alex");
    const optimistic = getMatches()[0].goals![0];
    expect(getMatches()[0].goals).toHaveLength(1);
    expect(optimistic).toMatchObject({ scorerId: "alex", team: 0, pending: true });

    rerenderMatches();
    await act(() => result.current.removeGoal(match.id, optimistic.id));
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(getMatches()[0].goals).toHaveLength(1);

    await act(async () => {
      request.resolve({ data: [savedGoal], error: null });
      await pending;
    });
    expect(getMatches()[0].goals).toHaveLength(1);
    expect(getMatches()[0].goals![0]).toMatchObject({
      id: savedGoal.id, elapsedSeconds: 42, undoable: true,
    });
    expect(getMatches()[0].goals![0].pending).toBeFalsy();
    rerenderMatches();
    rpc.mockResolvedValueOnce({ data: true, error: null });
    await act(() => result.current.removeGoal(match.id, savedGoal.id));
    expect(rpc).toHaveBeenLastCalledWith("remove_match_goal", {
      p_match_id: match.id, p_goal_id: savedGoal.id,
    });
    expect(getMatches()[0].goals).toEqual([]);
  });

  it.each([new Error("Connexion interrompue"), null])(
    "retire uniquement le but provisoire en cas d’échec ou de réponse vide (%s)",
    async (error) => {
      const request = deferred<GoalResponse>();
      rpc.mockReturnValueOnce(request.promise);
      const previous = {
        id: "previous", scorerId: "sam", team: 1 as const,
        createdAt: new Date().toISOString(), elapsedSeconds: 10, undoable: true,
      };
      const { result, getMatches, props } = setup([{ ...match, goals: [previous] }], { session });
      const pending = result.current.recordGoal(match.id, "alex");
      expect(getMatches()[0].goals).toHaveLength(2);
      await act(async () => {
        request.resolve({ data: null, error });
        await pending;
      });
      expect(getMatches()[0].goals).toEqual([previous]);
      expect(props.setMatchNotice).toHaveBeenLastCalledWith(
        expect.stringContaining("Impossible d’ajouter le but"),
      );
    },
  );

  it("conserve deux buts rapides quand les réponses arrivent dans l’ordre inverse", async () => {
    const first = deferred<GoalResponse>();
    const second = deferred<GoalResponse>();
    rpc.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    const { result, getMatches } = setup([match], { session });
    const firstPending = result.current.recordGoal(match.id, "alex");
    const secondPending = result.current.recordGoal(match.id, "sam");
    expect(getMatches()[0].goals?.map((goal) => goal.team)).toEqual([0, 1]);
    await act(async () => {
      second.resolve({ data: [{ ...savedGoal, id: "second", scorer_id: "sam", team: 1 }], error: null });
      await secondPending;
      first.resolve({ data: [savedGoal], error: null });
      await firstPending;
    });
    expect(getMatches()[0].goals?.map((goal) => [goal.id, goal.undoable])).toEqual([
      [savedGoal.id, false], ["second", true],
    ]);
  });

  it("préserve le second but et l’erreur si le premier échoue", async () => {
    const first = deferred<GoalResponse>();
    const second = deferred<GoalResponse>();
    rpc.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    const { result, getMatches, props } = setup([match], { session });
    const firstPending = result.current.recordGoal(match.id, "alex");
    const secondPending = result.current.recordGoal(match.id, "sam");
    await act(async () => {
      first.resolve({ data: null, error: new Error("Connexion interrompue") });
      await firstPending;
    });
    expect(getMatches()[0].goals).toHaveLength(1);
    expect(getMatches()[0].goals![0]).toMatchObject({ scorerId: "sam", pending: true });
    await act(async () => {
      second.resolve({ data: [{ ...savedGoal, id: "second", scorer_id: "sam", team: 1 }], error: null });
      await secondPending;
    });
    expect(getMatches()[0].goals).toHaveLength(1);
    expect(getMatches()[0].goals![0].id).toBe("second");
    expect(props.setMatchNotice).toHaveBeenLastCalledWith(
      expect.stringContaining("Connexion interrompue"),
    );
  });

  it("garde l’annulation du but confirmé si le but suivant échoue", async () => {
    const first = deferred<GoalResponse>();
    const second = deferred<GoalResponse>();
    rpc.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    const { result, getMatches } = setup([match], { session });
    const firstPending = result.current.recordGoal(match.id, "alex");
    const secondPending = result.current.recordGoal(match.id, "sam");
    await act(async () => {
      first.resolve({ data: [savedGoal], error: null });
      await firstPending;
      second.resolve({ data: null, error: new Error("Connexion interrompue") });
      await secondPending;
    });
    expect(getMatches()[0].goals).toHaveLength(1);
    expect(getMatches()[0].goals![0]).toMatchObject({ id: savedGoal.id, undoable: true });
  });

  it("n’ajoute pas de but local lorsque la session Supabase a expiré", async () => {
    const { result, getMatches, props } = setup([match]);
    await act(() => result.current.recordGoal(match.id, "alex"));
    expect(getMatches()[0].goals).toEqual([]);
    expect(rpc).not.toHaveBeenCalled();
    expect(props.setMatchNotice).toHaveBeenLastCalledWith(
      expect.stringContaining("Votre session a expiré"),
    );
  });

  it("attend le but confirmé avant de terminer le match", async () => {
    const goal = deferred<GoalResponse>();
    rpc.mockReturnValueOnce(goal.promise).mockResolvedValueOnce({
      data: [{ status: "finished", started_at: null, elapsed_seconds: 45 }],
      error: null,
    });
    const { result, getMatches } = setup([match], { session });
    const pendingGoal = result.current.recordGoal(match.id, "alex");
    const pendingFinish = result.current.setMatchState(match.id, "finish");
    expect(rpc).toHaveBeenCalledTimes(1);
    await act(async () => {
      goal.resolve({ data: [savedGoal], error: null });
      await pendingGoal;
      expect(await pendingFinish).toBe(true);
    });
    expect(rpc).toHaveBeenLastCalledWith("set_match_state", {
      p_match_id: match.id, p_action: "finish",
    });
    expect(getMatches()[0]).toMatchObject({
      status: "finished", goals: [{ id: "server-goal", team: 0 }],
    });
  });

  it("ne termine pas le match si un but en cours échoue", async () => {
    const goal = deferred<GoalResponse>();
    rpc.mockReturnValueOnce(goal.promise);
    const { result, props } = setup([match], { session });
    const pendingGoal = result.current.recordGoal(match.id, "alex");
    const pendingFinish = result.current.setMatchState(match.id, "finish");
    await act(async () => {
      goal.resolve({ data: null, error: new Error("Connexion interrompue") });
      await pendingGoal;
      expect(await pendingFinish).toBe(false);
    });
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(props.setMatchNotice).toHaveBeenLastCalledWith(
      expect.stringContaining("Une action n’a pas été enregistrée"),
    );
  });

  it("attend une pause en cours avant de terminer", async () => {
    const pause = deferred<{
      data: { status: string; started_at: null; elapsed_seconds: number }[];
      error: null;
    }>();
    rpc.mockReturnValueOnce(pause.promise).mockResolvedValueOnce({
      data: [{ status: "finished", started_at: null, elapsed_seconds: 45 }],
      error: null,
    });
    const { result, getMatches } = setup([match], { session });
    const pendingPause = result.current.setMatchState(match.id, "pause");
    const pendingFinish = result.current.setMatchState(match.id, "finish");
    expect(rpc).toHaveBeenCalledTimes(1);
    await act(async () => {
      pause.resolve({ data: [{ status: "paused", started_at: null, elapsed_seconds: 45 }], error: null });
      await pendingPause;
      expect(await pendingFinish).toBe(true);
    });
    expect(getMatches()[0].status).toBe("finished");
  });

  it("attend l’échange avant de saisir un but pour la nouvelle équipe", async () => {
    const swap = deferred<{ data: { team_a: string[]; team_b: string[] }[]; error: null }>();
    rpc.mockReturnValueOnce(swap.promise);
    const { result, getMatches, rerenderMatches, props } = setup([match], { session });
    const pendingSwap = result.current.swapPlayers(match.id, "alex", "sam");
    expect(await result.current.recordGoal(match.id, "alex")).toBe(false);
    expect(props.setMatchNotice).toHaveBeenLastCalledWith(expect.stringContaining("Patientez"));
    await act(async () => {
      swap.resolve({ data: [{ team_a: ["sam"], team_b: ["alex"] }], error: null });
      await pendingSwap;
    });
    rerenderMatches();
    rpc.mockResolvedValueOnce({ data: [{ ...savedGoal, team: 1 }], error: null });
    await act(() => result.current.recordGoal(match.id, "alex"));
    expect(getMatches()[0].goals?.[0]).toMatchObject({ scorerId: "alex", team: 1 });
  });

  it("conserve l’équipe et le but après échange puis clôture côté serveur", async () => {
    const stored = { status: "in_progress", team_a: ["alex"], team_b: ["sam"], goals: [] as typeof savedGoal[] };
    rpc.mockImplementation(async (name: string) => {
      if (name === "swap_match_teams") {
        stored.team_a = ["sam"];
        stored.team_b = ["alex"];
        return { data: [{ team_a: stored.team_a, team_b: stored.team_b }], error: null };
      }
      if (name === "record_match_goal") {
        stored.goals.push({ ...savedGoal, team: 1 });
        return { data: stored.goals, error: null };
      }
      if (name === "set_match_state") {
        stored.status = "finished";
        return { data: [{ status: stored.status, started_at: null, elapsed_seconds: 45 }], error: null };
      }
      throw new Error(`Unexpected RPC: ${name}`);
    });
    const { result, getMatches, rerenderMatches } = setup([match], { session });
    await act(() => result.current.swapPlayers(match.id, "alex", "sam"));
    rerenderMatches();
    await act(() => result.current.recordGoal(match.id, "alex"));
    rerenderMatches();
    await act(() => result.current.setMatchState(match.id, "finish"));
    expect(stored).toMatchObject({
      status: "finished", team_a: ["sam"], team_b: ["alex"],
      goals: [{ scorer_id: "alex", team: 1 }],
    });
    expect(getMatches()[0]).toMatchObject({
      status: "finished", teams: [["sam"], ["alex"]],
      goals: [{ scorerId: "alex", team: 1 }],
    });
  });

  it("ne lance ni ne termine ni n’échange localement sans session Supabase", async () => {
    const { result, getMatches, props } = setup([match]);
    await act(() => result.current.setMatchState(match.id, "finish"));
    await act(() => result.current.swapPlayers(match.id, "alex", "sam"));
    expect(getMatches()[0]).toMatchObject({ status: "in_progress", teams: [["alex"], ["sam"]] });
    expect(rpc).not.toHaveBeenCalled();
    expect(props.setMatchNotice).toHaveBeenLastCalledWith(expect.stringContaining("Votre session a expiré"));

    const scheduled = { ...match, status: "scheduled" as const };
    const start = setup([scheduled]);
    await act(() => start.result.current.startMatch(match.id, [["alex"], ["sam"]]));
    expect(start.getMatches()[0].status).toBe("scheduled");
    expect(start.props.setMatchNotice).toHaveBeenLastCalledWith(expect.stringContaining("Votre session a expiré"));
  });
});

describe("useMatchActions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    supabaseState.current = null;
    rpc.mockResolvedValue({ data: [], error: null });
  });

  it("inscrit le joueur courant dans un match de démonstration", async () => {
    const match: MatchSlot = {
      id: "match-1",
      date: "2030-06-15",
      time: "19:30",
      venue: "Stade municipal",
      maxPlayers: 10,
      attendees: ["player-1"],
    };
    const { result, getMatches } = setup([match]);

    await act(() => result.current.registerForMatch("match-1"));

    expect(getMatches()[0].attendees).toEqual(["player-1", currentPlayerId]);
  });

  it.each([false, true])(
    "inscrit un invité du club avec son identité persistante (Supabase : %s)",
    async (withSupabase) => {
      const match: MatchSlot = {
        id: "match-guest",
        date: "2030-06-15",
        time: "19:30",
        venue: "Stade municipal",
        maxPlayers: 3,
        attendees: [currentPlayerId, "another-guest"],
        attendeeNames: { "another-guest": "Lou" },
        teams: [[currentPlayerId], ["another-guest"]],
      };
      if (withSupabase) {
        supabaseState.current = { rpc };
        rpc.mockResolvedValueOnce({
          data: [{
            attendees: [currentPlayerId, "another-guest", "guest-1"],
            attendee_names: { "another-guest": "Lou", "guest-1": "Paul" },
          }],
          error: null,
        });
      }
      const { result, getMatches } = setup([match], {
        session: withSupabase ? ({} as Session) : null,
        organizationMembers: [{
          user_id: "guest-1",
          display_name: "Paul",
          role: "member",
          is_guest: true,
        }],
      });

      await act(async () => {
        expect(await result.current.addPlayerToMatch(match.id, "guest-1")).toBe(true);
      });

      expect(getMatches()[0]).toMatchObject({
        attendees: [currentPlayerId, "another-guest", "guest-1"],
        attendeeNames: { "another-guest": "Lou", "guest-1": "Paul" },
        teams: undefined,
      });
      if (withSupabase) {
        expect(rpc).toHaveBeenCalledWith("add_player_to_match", {
          p_match_id: match.id,
          p_player_id: "guest-1",
        });
      } else {
        expect(rpc).not.toHaveBeenCalled();
      }
    },
  );

  it("permet au joueur de se désister et réinitialise la composition du match prêt", async () => {
    const match: MatchSlot = {
      id: "match-withdraw",
      date: "2030-06-15",
      time: "19:30",
      venue: "Stade municipal",
      maxPlayers: 2,
      attendees: [currentPlayerId, "player-2"],
      teams: [[currentPlayerId], ["player-2"]],
    };
    const { result, getMatches } = setup([match]);

    let removed = false;
    await act(async () => {
      removed = await result.current.removeAttendeeFromMatch(
        "match-withdraw",
        currentPlayerId,
      );
    });

    expect(removed).toBe(true);
    expect(getMatches()[0]).toMatchObject({
      attendees: ["player-2"],
      teams: undefined,
    });
  });

  it("permet au créateur de retirer un autre joueur", async () => {
    const match: MatchSlot = {
      id: "match-remove-player",
      createdBy: currentPlayerId,
      date: "2030-06-15",
      time: "19:30",
      venue: "Stade municipal",
      maxPlayers: 3,
      attendees: [currentPlayerId, "player-2", "guest-1"],
      attendeeNames: { "guest-1": "Alex" },
      teams: [[currentPlayerId, "player-2"], ["guest-1"]],
    };
    const { result, getMatches } = setup([match]);

    let removed = false;
    await act(async () => {
      removed = await result.current.removeAttendeeFromMatch(
        "match-remove-player",
        "guest-1",
      );
    });

    expect(removed).toBe(true);
    expect(getMatches()[0]).toMatchObject({
      attendees: [currentPlayerId, "player-2"],
      attendeeNames: {},
      teams: undefined,
    });
  });

  it("retire un joueur via Supabase et utilise la liste d’inscrits renvoyée", async () => {
    const match: MatchSlot = {
      id: "match-remove-rpc",
      date: "2030-06-15",
      time: "19:30",
      venue: "Stade municipal",
      maxPlayers: 2,
      attendees: [currentPlayerId, "player-2"],
      teams: [[currentPlayerId], ["player-2"]],
    };
    rpc.mockResolvedValueOnce({
      data: [{ attendees: ["player-2"], attendee_names: {} }],
      error: null,
    });
    supabaseState.current = { rpc };
    const { result, getMatches } = setup([match], {
      session: {} as Session,
    });

    let removed = false;
    await act(async () => {
      removed = await result.current.removeAttendeeFromMatch(
        "match-remove-rpc",
        currentPlayerId,
      );
    });

    expect(removed).toBe(true);
    expect(rpc).toHaveBeenCalledWith("remove_match_attendee", {
      p_match_id: "match-remove-rpc",
      p_attendee_id: currentPlayerId,
    });
    expect(getMatches()[0]).toMatchObject({
      attendees: ["player-2"],
      teams: undefined,
    });
  });

  it("notifie les joueurs quand une inscription rend le match complet", async () => {
    const match: MatchSlot = {
      id: "match-full",
      date: "2030-06-15",
      time: "19:30",
      venue: "Stade municipal",
      maxPlayers: 2,
      attendees: ["player-1"],
    };
    rpc.mockResolvedValueOnce({
      data: [{ attendees: ["player-1", currentPlayerId] }],
      error: null,
    });
    supabaseState.current = { rpc };
    const { result } = setup([match], { session: {} as Session });

    await act(() => result.current.registerForMatch("match-full"));

    expect(notifyMatchEvent).toHaveBeenCalledWith(
      "match_confirmed",
      "match-full",
    );
  });

  it("notifie les joueurs quand l’ajout d’un invité complète le match", async () => {
    const match: MatchSlot = {
      id: "match-guest-full",
      date: "2030-06-15",
      time: "19:30",
      venue: "Stade municipal",
      maxPlayers: 2,
      attendees: ["player-1"],
    };
    rpc.mockResolvedValueOnce({
      data: [
        {
          guest_id: "guest-1",
          attendees: ["player-1", "guest-1"],
          attendee_names: { "guest-1": "Alex" },
        },
      ],
      error: null,
    });
    supabaseState.current = { rpc };
    const { result } = setup([match], { session: {} as Session });

    await act(() => result.current.addGuestToMatch("match-guest-full", "Alex"));

    expect(notifyMatchEvent).toHaveBeenCalledWith(
      "match_confirmed",
      "match-guest-full",
    );
  });

  it("confirme le match si l’organisateur réduit les places jusqu’à complet", async () => {
    const match: MatchSlot = {
      id: "match-capacity-full",
      createdBy: currentPlayerId,
      date: "2030-06-15",
      time: "19:30",
      venue: "Stade municipal",
      maxPlayers: 4,
      attendees: ["player-1", "player-2"],
    };
    supabaseState.current = { rpc };
    const { result } = setup([match], {
      session: {} as Session,
      matchMaxPlayers: 2,
    });

    await act(() =>
      result.current.updateMatch("match-capacity-full", {
        preventDefault: vi.fn(),
      } as never),
    );

    expect(notifyMatchEvent).toHaveBeenCalledWith(
      "match_confirmed",
      "match-capacity-full",
    );
  });

  it("enregistre un but d’invité pour le résumé sans fiche de joueur", async () => {
    const match: MatchSlot = {
      id: "match-guest",
      date: "2030-06-15",
      time: "19:30",
      venue: "Stade municipal",
      maxPlayers: 2,
      attendees: ["player-1"],
      status: "in_progress",
      startedAt: new Date().toISOString(),
      teams: [["player-1"], ["guest-id"]],
      attendeeNames: { "guest-id": "Pote de Sam" },
      goals: [],
    };
    const { result, getMatches } = setup([match]);

    await act(() => result.current.recordGoal("match-guest", "guest-id"));

    expect(getMatches()[0].goals).toHaveLength(1);
    expect(getMatches()[0].goals?.[0]).toMatchObject({
      scorerId: "guest-id",
      team: 1,
    });
    expect(getMatches()[0].attendeeNames?.["guest-id"]).toBe("Pote de Sam");
  });

  it("annule un but d’un match en cours", async () => {
    const match: MatchSlot = {
      id: "match-live",
      date: "2030-06-15",
      time: "19:30",
      venue: "Stade municipal",
      maxPlayers: 2,
      attendees: ["player-1", "player-2"],
      status: "in_progress",
      startedAt: new Date().toISOString(),
      teams: [["player-1"], ["player-2"]],
      goals: [
        {
          id: "goal-1",
          scorerId: "player-1",
          team: 0,
          elapsedSeconds: 30,
          createdAt: new Date().toISOString(),
        },
      ],
    };
    const { result, getMatches } = setup([match]);

    await act(() => result.current.removeGoal("match-live", "goal-1"));

    expect(getMatches()[0].goals).toEqual([]);
  });

  it("réinitialise un match actif sans perdre les équipes ni les inscriptions", async () => {
    const match: MatchSlot = {
      id: "match-live",
      date: "2030-06-15",
      time: "19:30",
      venue: "Stade municipal",
      maxPlayers: 2,
      attendees: ["player-1", "player-2"],
      status: "in_progress",
      startedAt: new Date().toISOString(),
      elapsedSeconds: 30,
      teams: [["player-1"], ["player-2"]],
      goals: [
        {
          id: "goal-1",
          scorerId: "player-1",
          team: 0,
          elapsedSeconds: 20,
          createdAt: new Date().toISOString(),
        },
      ],
    };
    const { result, getMatches } = setup([match]);

    const reset = await act(() => result.current.resetMatch("match-live"));

    expect(reset).toBe(true);
    expect(getMatches()[0]).toMatchObject({
      status: "scheduled",
      elapsedSeconds: 0,
      attendees: ["player-1", "player-2"],
      teams: [["player-1"], ["player-2"]],
      goals: [],
    });
    expect(getMatches()[0].startedAt).toBeUndefined();
  });

  it("ajoute l’ami au match avec son pseudo et sans profil joueur", async () => {
    const match: MatchSlot = {
      id: "match-guest",
      date: "2030-06-15",
      time: "19:30",
      venue: "Stade municipal",
      maxPlayers: 4,
      attendees: ["player-1"],
    };
    const { result, getMatches } = setup([match]);

    await act(() => result.current.addGuestToMatch("match-guest", "  Alex  "));

    const updatedMatch = getMatches()[0];
    const guestId = updatedMatch.attendees[1];
    expect(updatedMatch.attendeeNames).toEqual({ [guestId]: "Alex" });
    expect(updatedMatch.attendees).toHaveLength(2);
  });

  it("crée un match local et ferme le dialogue", async () => {
    const { result, props, getMatches } = setup([]);
    const preventDefault = vi.fn();

    await act(() => result.current.createMatch({ preventDefault } as never));

    expect(preventDefault).toHaveBeenCalledOnce();
    expect(getMatches()).toHaveLength(1);
    expect(getMatches()[0]).toMatchObject({
      venue: "Stade municipal",
      attendees: [currentPlayerId],
    });
    expect(props.closeMatchDialog).toHaveBeenCalledOnce();
    expect(props.showMatchesView).toHaveBeenCalledOnce();
  });

  it("annule un match créé par le joueur courant", async () => {
    const match: MatchSlot = {
      id: "match-cancel",
      createdBy: currentPlayerId,
      date: "2030-06-15",
      time: "19:30",
      venue: "Stade municipal",
      maxPlayers: 10,
      attendees: [currentPlayerId, "player-2"],
    };
    const { result, getMatches, props } = setup([match]);
    let cancelled = false;

    await act(async () => {
      cancelled = await result.current.cancelMatch("match-cancel");
    });

    expect(cancelled).toBe(true);
    expect(getMatches()).toEqual([]);
    expect(props.setSelectedMatchId).toHaveBeenCalledWith("");
  });

  it("modifie un créneau local créé par le joueur courant", async () => {
    const match: MatchSlot = {
      id: "match-edit",
      createdBy: currentPlayerId,
      date: "2030-06-15",
      time: "19:30",
      venue: "Ancien terrain",
      maxPlayers: 10,
      attendees: [currentPlayerId, "player-2"],
    };
    const { result, props, getMatches } = setup([match]);
    const preventDefault = vi.fn();

    await act(() =>
      result.current.updateMatch("match-edit", { preventDefault } as never),
    );

    expect(preventDefault).toHaveBeenCalledOnce();
    expect(getMatches()[0]).toMatchObject({
      date: "2030-06-15",
      time: "19:30",
      venue: "Stade municipal",
      maxPlayers: 10,
    });
    expect(props.closeMatchDialog).toHaveBeenCalledOnce();
  });

  it("refuse de modifier un créneau à une date et heure passées", async () => {
    const match: MatchSlot = {
      id: "match-past-edit",
      createdBy: currentPlayerId,
      date: "2030-06-15",
      time: "19:30",
      venue: "Terrain actuel",
      maxPlayers: 10,
      attendees: [],
    };
    const { result, props, getMatches } = setup([match], {
      matchDate: "2000-01-01",
      matchTime: "12:00",
    });

    await act(() =>
      result.current.updateMatch("match-past-edit", {
        preventDefault: vi.fn(),
      } as never),
    );

    expect(getMatches()[0]).toEqual(match);
    expect(props.setFeatureNotice).toHaveBeenCalledWith(
      "La date et l’heure du créneau doivent être dans le futur.",
    );
    expect(props.closeMatchDialog).not.toHaveBeenCalled();
  });

  it("lance un match complet et attribue un but à la bonne équipe", async () => {
    const match: MatchSlot = {
      id: "match-live",
      date: "2030-06-15",
      time: "19:30",
      venue: "Stade municipal",
      maxPlayers: 2,
      attendees: ["alex", "sam"],
    };
    const { result, getMatches, rerenderMatches } = setup([match]);

    await act(() =>
      result.current.startMatch("match-live", [["alex"], ["sam"]]),
    );

    expect(getMatches()[0]).toMatchObject({
      status: "in_progress",
      teams: [["alex"], ["sam"]],
    });
    rerenderMatches();
    await act(() => result.current.recordGoal("match-live", "alex"));

    expect(getMatches()[0].goals).toHaveLength(1);
    expect(getMatches()[0].goals?.[0]).toMatchObject({
      scorerId: "alex",
      team: 0,
    });
  });

  it("enregistre les équipes d’un match complet sans le démarrer", async () => {
    const match: MatchSlot = {
      id: "match-scheduled-teams",
      date: "2030-06-15",
      time: "19:30",
      venue: "Stade municipal",
      maxPlayers: 4,
      attendees: ["alex", "ava", "sam", "sasha"],
    };
    const { result, getMatches, props } = setup([match]);

    let saved = false;
    await act(async () => {
      saved = await result.current.saveScheduledMatchTeams(
        "match-scheduled-teams",
        [
          ["sam", "ava"],
          ["alex", "sasha"],
        ],
      );
    });

    expect(saved).toBe(true);
    expect(getMatches()[0].status).toBeUndefined();
    expect(getMatches()[0].teams).toEqual([
      ["sam", "ava"],
      ["alex", "sasha"],
    ]);
    expect(props.setMatchNotice).toHaveBeenCalledWith("");
  });

  it("permet à un membre non inscrit d’enregistrer la composition", async () => {
    const match: MatchSlot = {
      id: "match-scheduled-teams",
      date: "2030-06-15",
      time: "19:30",
      venue: "Stade municipal",
      maxPlayers: 4,
      attendees: ["alex", "ava", "sam", "sasha"],
    };
    const teams: [string[], string[]] = [
      ["sam", "ava"],
      ["alex", "sasha"],
    ];
    rpc.mockResolvedValueOnce({
      data: [{ team_a: teams[0], team_b: teams[1] }],
      error: null,
    });
    supabaseState.current = { rpc };
    const { result, getMatches } = setup([match], {
      session: {} as Session,
    });

    let saved = false;
    await act(async () => {
      saved = await result.current.saveScheduledMatchTeams(match.id, teams);
    });

    expect(saved).toBe(true);
    expect(rpc).toHaveBeenCalledWith("save_scheduled_match_teams", {
      p_match_id: match.id,
      p_team_a: teams[0],
      p_team_b: teams[1],
    });
    expect(getMatches()[0].teams).toEqual(teams);
  });

  it("échange un joueur de chaque équipe en conservant les effectifs", async () => {
    const match: MatchSlot = {
      id: "match-live",
      date: "2030-06-15",
      time: "19:30",
      venue: "Stade municipal",
      maxPlayers: 4,
      attendees: ["alex", "ava", "sam", "sasha"],
      status: "in_progress",
      startedAt: "2030-06-15T19:30:00.000Z",
      teams: [
        ["alex", "ava"],
        ["sam", "sasha"],
      ],
      goals: [],
    };
    const { result, getMatches } = setup([match]);

    await act(() => result.current.swapPlayers("match-live", "alex", "sasha"));

    expect(getMatches()[0].teams).toEqual([
      ["sasha", "ava"],
      ["sam", "alex"],
    ]);
  });

  it("autorise les buts et échanges pendant la pause sans avancer le chrono", async () => {
    const match: MatchSlot = {
      id: "match-paused",
      date: "2030-06-15",
      time: "19:30",
      venue: "Stade municipal",
      maxPlayers: 4,
      attendees: ["alex", "ava", "sam", "sasha"],
      status: "paused",
      elapsedSeconds: 78,
      teams: [
        ["alex", "ava"],
        ["sam", "sasha"],
      ],
      goals: [],
    };
    const { result, getMatches } = setup([match]);

    await act(() => result.current.recordGoal("match-paused", "alex"));
    await act(() =>
      result.current.swapPlayers("match-paused", "alex", "sasha"),
    );

    expect(getMatches()[0].goals?.[0]).toMatchObject({
      scorerId: "alex",
      elapsedSeconds: 78,
    });
    expect(getMatches()[0].teams).toEqual([
      ["sasha", "ava"],
      ["sam", "alex"],
    ]);
  });

  it("met en pause, reprend puis termine un match en conservant le temps", async () => {
    const match: MatchSlot = {
      id: "match-live",
      date: "2030-06-15",
      time: "19:30",
      venue: "Stade municipal",
      maxPlayers: 2,
      attendees: ["alex", "sam"],
      status: "in_progress",
      startedAt: new Date(Date.now() - 5_000).toISOString(),
      elapsedSeconds: 12,
      teams: [["alex"], ["sam"]],
      goals: [],
    };
    const { result, getMatches, rerenderMatches } = setup([match]);

    await act(() => result.current.setMatchState("match-live", "pause"));
    expect(getMatches()[0]).toMatchObject({ status: "paused" });
    expect(getMatches()[0].elapsedSeconds).toBeGreaterThanOrEqual(17);
    const elapsedAtPause = getMatches()[0].elapsedSeconds;

    rerenderMatches();
    await act(() => result.current.setMatchState("match-live", "resume"));
    expect(getMatches()[0]).toMatchObject({ status: "in_progress" });
    expect(getMatches()[0].elapsedSeconds).toBe(elapsedAtPause);

    rerenderMatches();
    await act(() => result.current.setMatchState("match-live", "finish"));
    expect(getMatches()[0]).toMatchObject({ status: "finished" });
    expect(getMatches()[0].startedAt).toBeUndefined();
  });
});
