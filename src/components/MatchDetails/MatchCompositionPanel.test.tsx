import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MatchCompositionPanel, type CompositionPoll } from "./MatchCompositionPanel";
import type { MatchSlot } from "../../types";

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock("../../lib/supabase/supabase", () => ({ supabase: { rpc } }));

const poll: CompositionPoll = {
  revision: "revision-1",
  proposals: [
    [["a", "b"], ["c", "d"]],
    [["a", "c"], ["b", "d"]],
  ],
  scores: { a: 71, b: 71, c: 71, d: 71 },
  names: { a: "Alex", b: "Baptiste", c: "Camille", d: "Dominique" },
  counts: [0, 0],
  eligible: 4,
  myVote: null,
  selected: 0,
  manual: false,
  closed: false,
  canVote: true,
  teams: [["a", "b"], ["c", "d"]],
  venue: "Terrain",
};
const match: MatchSlot = {
  id: "match-1", date: "2026-12-20", time: "12:00", venue: "Terrain",
  maxPlayers: 4, attendees: ["a", "b", "c", "d"], attendeeNames: { d: "Dominique" },
  status: "scheduled",
};

describe("MatchCompositionPanel", () => {
  beforeEach(() => {
    rpc.mockReset();
    rpc.mockResolvedValue({ data: poll, error: null });
  });

  it("retient la première sans voter et affiche le seuil absolu", async () => {
    render(<MatchCompositionPanel match={match} />);
    expect(await screen.findByText("Composition 1 · Retenue")).toBeInTheDocument();
    expect(screen.getByText(/doit obtenir 3 voix sur 4 joueurs du club inscrits/)).toBeInTheDocument();
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith("get_match_composition", { p_match_id: match.id });
    expect(screen.getByRole("button", { name: "Voter pour la composition 1" })).toHaveAttribute("aria-pressed", "false");
  });

  it("envoie la révision et affiche la sélection renvoyée par le serveur", async () => {
    rpc.mockResolvedValueOnce({ data: poll, error: null }).mockResolvedValueOnce({
      data: { ...poll, counts: [0, 3], myVote: 1, selected: 1, teams: poll.proposals[1] },
      error: null,
    });
    const onStartMatch = vi.fn();
    render(<MatchCompositionPanel match={match} onStartMatch={onStartMatch} />);
    fireEvent.click(await screen.findByRole("button", { name: "Voter pour la composition 2" }));
    expect(await screen.findByText("Composition 2 · Retenue")).toBeInTheDocument();
    expect(rpc).toHaveBeenLastCalledWith("vote_match_composition", {
      p_match_id: match.id, p_revision: poll.revision, p_choice: 1,
    });
    fireEvent.click(screen.getByRole("button", { name: "Lancer le match" }));
    expect(onStartMatch).toHaveBeenCalledWith(poll.proposals[1]);
  });

  it("ne simule pas de succès lorsqu’un vote est refusé", async () => {
    rpc.mockResolvedValueOnce({ data: poll, error: null })
      .mockResolvedValueOnce({ data: null, error: { message: "Le vote est clos." } });
    render(<MatchCompositionPanel match={match} />);
    fireEvent.click(await screen.findByRole("button", { name: "Voter pour la composition 2" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Le vote est clos.");
    expect(screen.getByText("Composition 1 · Retenue")).toBeInTheDocument();
  });

  it("remplace le bloc actuel par deux compositions avec le design existant, sans doublon ni lien invité", async () => {
    const { container } = render(<MatchCompositionPanel match={match} onStartMatch={vi.fn()} />);
    await screen.findByText("Composition 1 · Retenue");
    expect(screen.getAllByRole("heading", { name: /^Composition [12]/ })).toHaveLength(2);
    expect(screen.queryByRole("heading", { name: "Composition du match" })).not.toBeInTheDocument();
    expect(container.querySelectorAll(".match-team-player--red")).toHaveLength(4);
    expect(container.querySelectorAll(".match-team-player--blue")).toHaveLength(4);
    expect(screen.getAllByRole("button", { name: "Lancer le match" })).toHaveLength(1);
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
    expect(screen.queryByText(/Liens personnels/)).not.toBeInTheDocument();
  });

  it("désactive les votes des non-inscrits et des scrutins clos", async () => {
    rpc.mockResolvedValue({ data: { ...poll, canVote: false }, error: null });
    const { unmount } = render(<MatchCompositionPanel match={match} />);
    expect(await screen.findByRole("button", { name: "Voter pour la composition 2" })).toBeDisabled();
    unmount();
    rpc.mockResolvedValue({ data: { ...poll, closed: true }, error: null });
    render(<MatchCompositionPanel match={match} />);
    expect(await screen.findByRole("button", { name: "Voter pour la composition 1" })).toBeDisabled();
  });

  it("ne propose pas de vote lorsqu’il n’existe qu’une solution optimale", async () => {
    rpc.mockResolvedValue({ data: { ...poll, proposals: [poll.proposals[0]] }, error: null });
    render(<MatchCompositionPanel match={match} />);
    expect(await screen.findByText("Une seule composition atteint le meilleur équilibre.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Voter pour/ })).not.toBeInTheDocument();
  });

  it("conserve l’édition manuelle de la composition retenue sans afficher les anciennes propositions", async () => {
    const onSaveTeams = vi.fn().mockResolvedValue(true);
    render(<MatchCompositionPanel match={match} onStartMatch={vi.fn()} onSaveTeams={onSaveTeams} />);
    fireEvent.click(await screen.findByRole("button", { name: "Modifier la composition" }));
    fireEvent.click(screen.getByRole("button", { name: "Sélectionner Alex dans l'équipe Rouge" }));
    fireEvent.click(screen.getByRole("button", { name: "Sélectionner Camille dans l'équipe Bleue" }));
    fireEvent.click(screen.getByRole("button", { name: "Échanger les joueurs sélectionnés" }));
    await waitFor(() => expect(onSaveTeams).toHaveBeenCalledWith([["c", "b"], ["a", "d"]]));
    expect(await screen.findByText("Composition ajustée manuellement : le vote est clos.")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: /^Composition [12]/ })).not.toBeInTheDocument();
    expect(screen.getAllByRole("heading", { name: /Équipe (Rouge|Bleue)/ })).toHaveLength(2);
  });
});
