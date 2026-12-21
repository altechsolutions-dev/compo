import { act, renderHook, waitFor } from "@testing-library/react";
import type { Session } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";
import { useMatches } from "./useMatches";

const { supabaseRpc } = vi.hoisted(() => ({ supabaseRpc: vi.fn() }));

vi.mock("../../lib/supabase/supabase", () => ({
  supabase: { rpc: supabaseRpc },
}));

describe("useMatches", () => {
  it("masque les matchs du club précédent pendant le chargement ou sans club", async () => {
    const row = {
      id: "old-match", match_date: "2030-06-15", match_time: "19:30",
      venue: "Ancien club", max_players: 2, attendees: [],
    };
    let finishLoading: (value: { data: typeof row[]; error: null }) => void = () => {};
    supabaseRpc.mockResolvedValueOnce({ data: [row], error: null })
      .mockReturnValueOnce(new Promise((resolve) => { finishLoading = resolve; }));
    const session = { user: { id: "user-1" } } as Session;
    const initialProps: { club: string | null } = { club: "old-club" };
    const { result, rerender } = renderHook(({ club }: { club: string | null }) =>
      useMatches({ session, organizationId: club, organizationMembers: [] }),
    { initialProps });
    await waitFor(() => expect(result.current.allMatches[0]?.id).toBe("old-match"));
    rerender({ club: "new-club" });
    expect(result.current.isLoadingMatches).toBe(true);
    expect(result.current.allMatches).toEqual([]);
    await act(async () => finishLoading({ data: [{ ...row, id: "new-match" }], error: null }));
    expect(result.current.allMatches[0].id).toBe("new-match");
    rerender({ club: null });
    expect(result.current.allMatches).toEqual([]);
  });

  it("termine le chargement et annonce un échec au lieu de garder les matchs locaux", async () => {
    supabaseRpc.mockResolvedValueOnce({ data: null, error: { message: "Club indisponible" } });
    const { result } = renderHook(() => useMatches({
      session: { user: { id: "user-1" } } as Session,
      organizationId: "club", organizationMembers: [],
    }));
    await waitFor(() => expect(result.current.isLoadingMatches).toBe(false));
    expect(result.current.matchNotice).toContain("Club indisponible");
    expect(result.current.allMatches).toEqual([]);
  });

  it("ne masque pas l’échec d’une action quand le chargement des matchs se termine", async () => {
    let finishLoading!: (value: { data: []; error: null }) => void;
    supabaseRpc.mockReturnValueOnce(new Promise((resolve) => { finishLoading = resolve; }));
    const { result } = renderHook(() => useMatches({
      session: { user: { id: "user-1" } } as Session,
      organizationId: "club", organizationMembers: [],
    }));
    act(() => result.current.setMatchNotice("Impossible d’ajouter le but : connexion interrompue"));
    await act(async () => { finishLoading({ data: [], error: null }); });
    expect(result.current.matchNotice).toBe("Impossible d’ajouter le but : connexion interrompue");
  });

  it("filtre les matchs disponibles et persiste les modifications locales", () => {
    localStorage.setItem(
      "compo-matches",
      JSON.stringify([
        {
          id: "full",
          date: "2030-06-15",
          time: "19:30",
          venue: "Terrain A",
          maxPlayers: 1,
          attendees: ["player-1"],
        },
        {
          id: "open",
          date: "2030-06-16",
          time: "19:30",
          venue: "Terrain B",
          maxPlayers: 2,
          attendees: [],
        },
        {
          id: "live",
          date: "2030-06-17",
          time: "19:30",
          venue: "Terrain C",
          maxPlayers: 2,
          attendees: ["player-1", "player-2"],
          status: "in_progress",
          startedAt: "2030-06-17T19:30:00.000Z",
          teams: [["player-1"], ["player-2"]],
          goals: [],
        },
        {
          id: "finished",
          date: "2030-06-18",
          time: "19:30",
          venue: "Terrain D",
          maxPlayers: 2,
          attendees: ["player-1", "player-2"],
          status: "finished",
          elapsedSeconds: 3600,
          teams: [["player-1"], ["player-2"]],
          goals: [],
        },
      ]),
    );
    const { result } = renderHook(() =>
      useMatches({
        session: null,
        organizationId: null,
        organizationMembers: [],
      }),
    );

    act(() => result.current.setMatchFilter("available"));

    expect(result.current.filteredMatches.map((match) => match.id)).toEqual([
      "open",
      "live",
    ]);
    expect(
      result.current.visibleMatches.map((match) => match.id),
    ).not.toContain("finished");
    expect(result.current.allMatches.map((match) => match.id)).toContain(
      "finished",
    );

    act(() => result.current.setMatches([]));

    expect(JSON.parse(localStorage.getItem("compo-matches") ?? "null")).toEqual(
      [],
    );
  });

  it("ne recharge pas les matchs si la référence de session change pour le même utilisateur", async () => {
    supabaseRpc.mockResolvedValue({ data: [], error: null });
    const session = { user: { id: "user-1" } } as Session;
    const { rerender } = renderHook(
      ({ currentSession }) =>
        useMatches({
          session: currentSession,
          organizationId: "organization-1",
          organizationMembers: [],
        }),
      { initialProps: { currentSession: session } },
    );

    rerender({ currentSession: { user: { id: "user-1" } } as Session });

    expect(supabaseRpc).toHaveBeenCalledTimes(1);
    expect(supabaseRpc).toHaveBeenCalledWith("get_match_slots", {
      p_organization_id: "organization-1",
    });
  });

  it("ne laisse pas un rafraîchissement effacer ou doubler un but local en cours d’enregistrement", async () => {
    vi.useFakeTimers();
    const serverGoal = {
      id: "server-goal", scorer_id: "user-1", team: 0,
      elapsed_seconds: 30, created_at: new Date().toISOString(), undoable: true,
    };
    const row = {
      id: "match-1", match_date: "2030-06-17", match_time: "19:30",
      venue: "Terrain", max_players: 2, attendees: ["user-1", "user-2"],
      status: "in_progress", started_at: new Date().toISOString(),
      team_a: ["user-1"], team_b: ["user-2"], goals: [serverGoal],
    };
    type Response = { data: typeof row[]; error: null };
    let resolveRefresh!: (value: Response) => void;
    supabaseRpc.mockResolvedValueOnce({ data: [{ ...row, goals: [] }], error: null })
      .mockImplementation(() => new Promise<Response>((resolve) => { resolveRefresh = resolve; }));
    const session = { user: { id: "user-1" } } as Session;
    const { result, rerender, unmount } = renderHook(({ live }) => useMatches({
      session, organizationId: "club", organizationMembers: [], isLiveView: live,
    }), { initialProps: { live: false } });
    try {
      await act(async () => { await supabaseRpc.mock.results[0].value; });
      await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
      const localGoal = {
        id: "pending-goal", scorerId: "user-1", team: 0 as const,
        elapsedSeconds: 30, createdAt: serverGoal.created_at, pending: true,
      };
      act(() => result.current.setMatches((current) =>
        current.map((match) => ({ ...match, goals: [localGoal] })),
      ));
      await act(async () => { resolveRefresh({ data: [row], error: null }); });
      expect(result.current.matches[0].goals).toEqual([localGoal]);

      await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
      const confirmedGoal = { ...localGoal, id: serverGoal.id, pending: false };
      act(() => result.current.setMatches((current) =>
        current.map((match) => ({ ...match, goals: [confirmedGoal] })),
      ));
      await act(async () => { resolveRefresh({ data: [{ ...row, goals: [] }], error: null }); });
      expect(result.current.matches[0].goals).toEqual([confirmedGoal]);

      await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
      await act(async () => {
        resolveRefresh({ data: [{ ...row, goals: [serverGoal, { ...serverGoal, id: "other-goal" }] }], error: null });
      });
      expect(result.current.matches[0].goals?.map((goal) => goal.id)).toEqual([
        serverGoal.id, "other-goal",
      ]);
      supabaseRpc.mockResolvedValueOnce({ data: null, error: { message: "Réseau indisponible" } });
      await act(async () => { rerender({ live: true }); });
      expect(result.current.matches[0].goals).toHaveLength(2);
      expect(result.current.matchNotice).toContain("Réseau indisponible");
    } finally {
      unmount();
      vi.useRealTimers();
    }
  });

  it("ne laisse pas une réponse périmée annuler la clôture ou un échange", async () => {
    vi.useFakeTimers();
    const row = {
      id: "match-1", match_date: "2030-06-17", match_time: "19:30",
      venue: "Terrain", max_players: 2, attendees: ["user-1", "user-2"],
      status: "in_progress", started_at: new Date().toISOString(),
      team_a: ["user-1"], team_b: ["user-2"], goals: [],
    };
    type Response = { data: typeof row[]; error: null };
    let resolveRefresh!: (value: Response) => void;
    supabaseRpc.mockResolvedValueOnce({ data: [row], error: null })
      .mockImplementation(() => new Promise<Response>((resolve) => { resolveRefresh = resolve; }));
    const { result, unmount } = renderHook(() => useMatches({
      session: { user: { id: "user-1" } } as Session,
      organizationId: "club", organizationMembers: [],
    }));
    try {
      await act(async () => { await supabaseRpc.mock.results[0].value; });
      await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
      act(() => result.current.setMatches((current) => current.map((match) => ({
        ...match, status: "finished", teams: [["user-2"], ["user-1"]],
      }))));
      await act(async () => { resolveRefresh({ data: [row], error: null }); });
      expect(result.current.matches[0]).toMatchObject({
        status: "finished", teams: [["user-2"], ["user-1"]],
      });
    } finally {
      unmount();
      vi.useRealTimers();
    }
  });

  it("rafraîchit les matchs toutes les minutes", async () => {
    vi.useFakeTimers();
    supabaseRpc.mockResolvedValue({
      data: [
        {
          id: "match-1",
          created_by: "user-1",
          match_date: "2030-06-17",
          match_time: "19:30",
          venue: "Terrain A",
          max_players: 2,
          attendees: ["user-1", "user-2"],
          status: "in_progress",
          started_at: "2030-06-17T19:30:00.000Z",
          elapsed_seconds: 0,
          team_a: ["user-1"],
          team_b: ["user-2"],
          goals: [],
        },
      ],
      error: null,
    });
    const session = { user: { id: "user-1" } } as Session;
    const { result, rerender, unmount } = renderHook(
      ({ isLiveView }) =>
        useMatches({
          session,
          organizationId: "organization-1",
          organizationMembers: [],
          isLiveView,
        }),
      { initialProps: { isLiveView: false } },
    );

    try {
      await act(async () => {
        await supabaseRpc.mock.results[0].value;
        await Promise.resolve();
      });
      expect(supabaseRpc).toHaveBeenCalledTimes(1);
      expect(result.current.matches[0].createdBy).toBe("user-1");

      await act(async () => {
        await vi.advanceTimersByTimeAsync(59_999);
      });
      expect(supabaseRpc).toHaveBeenCalledTimes(1);

      await act(async () => {
        await vi.advanceTimersByTimeAsync(1);
      });
      expect(supabaseRpc).toHaveBeenCalledTimes(2);

      rerender({ isLiveView: false });
      await act(async () => {
        await Promise.resolve();
      });
      expect(supabaseRpc).toHaveBeenCalledTimes(2);
    } finally {
      unmount();
      vi.useRealTimers();
    }
  });
});
