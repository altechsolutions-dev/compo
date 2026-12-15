import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MatchCompositionPanel } from "./MatchCompositionPanel";
import type { MatchSlot } from "../../types";

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock("../../lib/supabase/supabase", () => ({ supabase: { rpc } }));

const composition = {
  names: { a: "Alex", b: "Baptiste", c: "Camille", d: "Dominique" },
  teams: [["a", "b"], ["c", "d"]],
};
const match: MatchSlot = {
  id: "match-1", date: "2026-12-20", time: "12:00", venue: "Terrain",
  maxPlayers: 4, attendees: ["a", "b", "c", "d"], status: "scheduled",
};

describe("MatchCompositionPanel", () => {
  beforeEach(() => {
    rpc.mockReset();
    rpc.mockResolvedValue({ data: composition, error: null });
  });

  it("affiche une seule composition dans le design existant, sans vote ni alternative", async () => {
    const onStartMatch = vi.fn();
    const { container } = render(<MatchCompositionPanel match={match} onStartMatch={onStartMatch} />);
    expect(await screen.findByRole("heading", { name: "Composition du match" })).toBeInTheDocument();
    expect(container.querySelectorAll(".match-team-player--red")).toHaveLength(2);
    expect(container.querySelectorAll(".match-team-player--blue")).toHaveLength(2);
    expect(screen.queryByText(/Composition [12]/)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Voter/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith("get_match_composition", { p_match_id: match.id });
    fireEvent.click(screen.getByRole("button", { name: "Lancer le match" }));
    expect(onStartMatch).toHaveBeenCalledWith(composition.teams);
  });

  it("conserve l’édition manuelle de la composition unique", async () => {
    const onSaveTeams = vi.fn().mockResolvedValue(true);
    render(<MatchCompositionPanel match={match} onStartMatch={vi.fn()} onSaveTeams={onSaveTeams} />);
    fireEvent.click(await screen.findByRole("button", { name: "Modifier la composition" }));
    fireEvent.click(screen.getByRole("button", { name: "Sélectionner Alex dans l'équipe Rouge" }));
    fireEvent.click(screen.getByRole("button", { name: "Sélectionner Camille dans l'équipe Bleue" }));
    fireEvent.click(screen.getByRole("button", { name: "Échanger les joueurs sélectionnés" }));
    await waitFor(() => expect(onSaveTeams).toHaveBeenCalledWith([["c", "b"], ["a", "d"]]));
    expect(await screen.findByRole("button", { name: "Modifier la composition" })).toBeInTheDocument();
    expect(screen.getAllByRole("heading", { name: /Équipe (Rouge|Bleue)/ })).toHaveLength(2);
  });

  it("ne remplace pas la composition quand un échange est refusé", async () => {
    const onStartMatch = vi.fn();
    render(<MatchCompositionPanel match={match} onStartMatch={onStartMatch} onSaveTeams={vi.fn().mockResolvedValue(false)} />);
    fireEvent.click(await screen.findByRole("button", { name: "Modifier la composition" }));
    fireEvent.click(screen.getByRole("button", { name: "Sélectionner Alex dans l'équipe Rouge" }));
    fireEvent.click(screen.getByRole("button", { name: "Sélectionner Camille dans l'équipe Bleue" }));
    fireEvent.click(screen.getByRole("button", { name: "Échanger les joueurs sélectionnés" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Échanger les joueurs sélectionnés" })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: "Lancer le match" }));
    expect(onStartMatch).toHaveBeenCalledWith(composition.teams);
  });

  it("signale un échec de chargement sans proposer une composition fictive", async () => {
    rpc.mockResolvedValue({ data: null, error: { message: "Accès refusé" } });
    render(<MatchCompositionPanel match={match} />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Accès refusé");
    expect(screen.queryByRole("heading", { name: "Composition du match" })).not.toBeInTheDocument();
  });
});
