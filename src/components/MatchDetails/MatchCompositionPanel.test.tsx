import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { MatchCompositionPanel } from "./MatchCompositionPanel";
import type { MatchSlot } from "../../types";

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock("../../lib/supabase/supabase", () => ({ supabase: { rpc } }));

const composition = {
  names: { a: "Alex", b: "Baptiste", c: "Camille", d: "Dominique" },
  teams: [["a", "b"], ["c", "d"]],
  canRegenerate: false,
};
const match: MatchSlot = {
  id: "match-1", date: "2026-12-20", time: "12:00", venue: "Terrain",
  maxPlayers: 4, attendees: ["a", "b", "c", "d"], status: "scheduled",
};

describe("MatchCompositionPanel", () => {
  beforeAll(() => {
    Object.defineProperties(HTMLDialogElement.prototype, {
      showModal: {
        configurable: true,
        value(this: HTMLDialogElement) { this.setAttribute("open", ""); },
      },
      close: {
        configurable: true,
        value(this: HTMLDialogElement) { this.removeAttribute("open"); },
      },
    });
  });

  afterAll(() => {
    Reflect.deleteProperty(HTMLDialogElement.prototype, "showModal");
    Reflect.deleteProperty(HTMLDialogElement.prototype, "close");
  });

  beforeEach(() => {
    vi.restoreAllMocks();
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
    expect(screen.queryByRole("button", { name: "Régénérer" })).not.toBeInTheDocument();
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith("get_match_composition", { p_match_id: match.id });
    fireEvent.click(screen.getByRole("button", { name: "Lancer le match" }));
    expect(onStartMatch).toHaveBeenCalledWith(composition.teams);
  });

  it("conserve l’édition manuelle de la composition unique", async () => {
    const onSaveTeams = vi.fn().mockResolvedValue(true);
    rpc.mockResolvedValueOnce({ data: composition, error: null }).mockResolvedValueOnce({
      data: { ...composition, teams: [["c", "b"], ["a", "d"]], canRegenerate: true },
      error: null,
    });
    render(<MatchCompositionPanel match={match} onStartMatch={vi.fn()} onSaveTeams={onSaveTeams} />);
    fireEvent.click(await screen.findByRole("button", { name: "Modifier la composition" }));
    fireEvent.click(screen.getByRole("button", { name: "Sélectionner Alex dans l'équipe Rouge" }));
    fireEvent.click(screen.getByRole("button", { name: "Sélectionner Camille dans l'équipe Bleue" }));
    fireEvent.click(screen.getByRole("button", { name: "Échanger les joueurs sélectionnés" }));
    await waitFor(() => expect(onSaveTeams).toHaveBeenCalledWith([["c", "b"], ["a", "d"]]));
    expect(await screen.findByRole("button", { name: "Modifier la composition" })).toBeInTheDocument();
    expect(screen.getAllByRole("heading", { name: /Équipe (Rouge|Bleue)/ })).toHaveLength(2);
    expect(screen.getByRole("button", { name: "Régénérer" })).toBeInTheDocument();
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

  it("régénère uniquement après confirmation et affiche la nouvelle composition seule", async () => {
    const updated = { ...composition, teams: [["a", "c"], ["b", "d"]], canRegenerate: true };
    rpc.mockResolvedValueOnce({ data: { ...composition, canRegenerate: true }, error: null })
      .mockResolvedValueOnce({ data: updated, error: null });
    const confirm = vi.spyOn(window, "confirm");
    const onStartMatch = vi.fn();
    render(<MatchCompositionPanel match={match} onStartMatch={onStartMatch} />);
    fireEvent.click(await screen.findByRole("button", { name: "Régénérer" }));
    const dialog = screen.getByRole("alertdialog", { name: "Régénérer la composition ?" });
    expect(dialog).toHaveAccessibleDescription(expect.stringContaining("échanges manuels"));
    expect(within(dialog).getByRole("button", { name: "Annuler" })).toHaveFocus();
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(confirm).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole("button", { name: "Oui, régénérer" }));
    await waitFor(() => expect(rpc).toHaveBeenLastCalledWith("regenerate_match_composition", {
      p_match_id: match.id, p_team_a: composition.teams[0], p_team_b: composition.teams[1],
    }));
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("button", { name: "Lancer le match" })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: "Lancer le match" }));
    expect(onStartMatch).toHaveBeenCalledWith(updated.teams);
    expect(screen.getAllByRole("heading", { name: "Composition du match" })).toHaveLength(1);
  });

  it("ne régénère pas si la confirmation est annulée", async () => {
    rpc.mockResolvedValue({ data: { ...composition, canRegenerate: true }, error: null });
    render(<MatchCompositionPanel match={match} />);
    fireEvent.click(await screen.findByRole("button", { name: "Régénérer" }));
    fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Annuler" }));
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(rpc).toHaveBeenCalledTimes(1);
  });

  it("ferme la confirmation avec Échap sans fermer le panneau du match", async () => {
    rpc.mockResolvedValue({ data: { ...composition, canRegenerate: true }, error: null });
    const parentKeyDown = vi.fn();
    window.addEventListener("keydown", parentKeyDown);
    try {
      render(<MatchCompositionPanel match={match} />);
      fireEvent.click(await screen.findByRole("button", { name: "Régénérer" }));
      const dialog = screen.getByRole("alertdialog");
      fireEvent.keyDown(dialog, { key: "Escape" });
      expect(parentKeyDown).not.toHaveBeenCalled();
      fireEvent(dialog, new Event("cancel", { cancelable: true }));
      expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
      expect(rpc).toHaveBeenCalledTimes(1);
    } finally {
      window.removeEventListener("keydown", parentKeyDown);
    }
  });

  it("conserve la composition et masque le bouton si l’alternative n’est plus disponible", async () => {
    rpc.mockResolvedValueOnce({ data: { ...composition, canRegenerate: true }, error: null })
      .mockResolvedValueOnce({ data: null, error: { message: "Aucune autre composition disponible." } });
    const onStartMatch = vi.fn();
    render(<MatchCompositionPanel match={match} onStartMatch={onStartMatch} />);
    fireEvent.click(await screen.findByRole("button", { name: "Régénérer" }));
    fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Oui, régénérer" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Aucune autre composition");
    expect(screen.queryByRole("button", { name: "Régénérer" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Lancer le match" }));
    expect(onStartMatch).toHaveBeenCalledWith(composition.teams);
  });

  it("masque la régénération après le début du match", async () => {
    rpc.mockResolvedValue({ data: { ...composition, canRegenerate: true }, error: null });
    render(<MatchCompositionPanel match={{ ...match, status: "in_progress" }} />);
    await screen.findByRole("heading", { name: "Composition du match" });
    expect(screen.queryByRole("button", { name: "Régénérer" })).not.toBeInTheDocument();
  });
});
