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
    expect(screen.getByText(/doit obtenir 3 voix sur 4 inscrits/)).toBeInTheDocument();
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

  it("vote pour l’invité identifié par son seul jeton personnel", async () => {
    render(<MatchCompositionPanel guestToken="personal-token" />);
    fireEvent.click(await screen.findByRole("button", { name: "Voter pour la composition 2" }));
    await waitFor(() => expect(rpc).toHaveBeenLastCalledWith("guest_match_composition", {
      p_token: "personal-token", p_revision: poll.revision, p_choice: 1,
    }));
    expect(screen.queryByRole("button", { name: "Lancer le match" })).not.toBeInTheDocument();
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

  it("crée un lien propre à l’invité et le rend partageable", async () => {
    render(<MatchCompositionPanel match={match} canManageGuestLinks />);
    fireEvent.click(await screen.findByRole("button", { name: "Créer le lien pour Dominique" }));
    const link = await screen.findByRole("link");
    const token = new URL(link.getAttribute("href")!).searchParams.get("composition");
    expect(token).toMatch(/^[a-f0-9]{64}$/);
    expect(rpc).toHaveBeenLastCalledWith("create_composition_guest_link", {
      p_match_id: match.id, p_voter_id: "d", p_token: token,
    });
  });
});
