import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { useOrganizationPlayerStats } from "./useOrganizationPlayerStats";

const { readStats } = vi.hoisted(() => ({ readStats: vi.fn() }));
vi.mock("../../lib/supabase/supabase", () => ({
  supabase: { from: () => ({ select: () => ({ eq: readStats }) }) },
}));

describe("useOrganizationPlayerStats", () => {
  it("masque immédiatement les notes de l’ancien club et ignore ses réponses tardives", async () => {
    let finishOldRequest: (value: { data: { user_id: string; overall_rating: number }[]; error: null }) => void = () => {};
    readStats.mockReturnValueOnce(new Promise((resolve) => { finishOldRequest = resolve; }))
      .mockResolvedValueOnce({ data: [{ user_id: "member", overall_rating: 63 }], error: null });
    const { result, rerender } = renderHook(({ club }) => useOrganizationPlayerStats(club, "profile"), {
      initialProps: { club: "old-club" },
    });
    expect(result.current.isLoadingPlayerStats).toBe(true);
    rerender({ club: "new-club" });
    expect(result.current.playerStats).toEqual([]);
    await waitFor(() => expect(result.current.playerStats[0]?.overall_rating).toBe(63));
    await act(async () => finishOldRequest({ data: [{ user_id: "member", overall_rating: 99 }], error: null }));
    expect(result.current.playerStats[0].overall_rating).toBe(63);
    expect(result.current.isLoadingPlayerStats).toBe(false);
  });

  it("affiche les erreurs sans générer de statistiques fictives", async () => {
    readStats.mockResolvedValueOnce({ data: null, error: { message: "Accès indisponible" } });
    const { result } = renderHook(() => useOrganizationPlayerStats("club", "profile"));
    await waitFor(() => expect(result.current.isLoadingPlayerStats).toBe(false));
    expect(result.current.playerStatsNotice).toContain("Accès indisponible");
    expect(result.current.playerStats).toEqual([]);
  });
});
