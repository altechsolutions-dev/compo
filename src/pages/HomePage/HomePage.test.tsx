import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppRouter } from "../../router/AppRouter";
import { useAuth } from "../../hooks/useAuth/useAuth";
import { AuthProvider } from "../../hooks/useAuth/AuthProvider";
import type { MatchSlot } from "../../types";

vi.mock("../../lib/supabase/supabase", () => ({ supabase: null, initialAuthCallbackMessage: "" }));

function DemoWorkspace() {
  const auth = useAuth();
  return <AuthProvider value={auth}><AppRouter authLoading={false} isConnected hasSupabase={false} loginPage={null} consentPage={null} /></AuthProvider>;
}

const next: MatchSlot = {
  id: "next", venue: "Prochain terrain", date: "2030-06-15", time: "19:30",
  status: "scheduled", maxPlayers: 2, attendees: ["alex", "sarah"], teams: [["alex"], ["sarah"]],
};

function openWorkspace(route = "/app/home") {
  return render(<MemoryRouter initialEntries={[route]}><DemoWorkspace /></MemoryRouter>);
}

describe("Parcours mobile Accueil / Club / Profil", () => {
  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem("compo-matches", JSON.stringify([
      { ...next, id: "later", venue: "Terrain suivant", date: "2030-06-20" },
      { ...next, id: "latest", venue: "Dernier terrain", date: "2020-06-12", status: "finished", elapsedSeconds: 3600 },
      next,
    ]));
  });

  it("met en avant prochain match et dernier résultat, sans dupliquer les suivants", () => {
    openWorkspace();
    expect(screen.getByRole("region", { name: "Prochain match" })).toHaveTextContent("Prochain terrain");
    expect(screen.getByRole("region", { name: "Dernier résultat" })).toHaveTextContent("Dernier terrain");
    const following = screen.getByRole("region", { name: "Les matchs suivants" });
    expect(within(following).getAllByRole("listitem")).toHaveLength(1);
    expect(following).toHaveTextContent("Terrain suivant");
    expect(following).not.toHaveTextContent("Prochain terrain");
    expect(screen.getAllByRole("tab")).toHaveLength(3);
  });

  it("regroupe calendrier, effectif et discussions et ouvre la grande fiche personnelle", async () => {
    openWorkspace();
    fireEvent.click(screen.getByRole("tab", { name: /Club/ }));
    fireEvent.click(screen.getByRole("button", { name: "Effectif" }));
    expect(screen.getByLabelText("Effectif du club")).toHaveTextContent("Alex Martin");
    expect(screen.getByRole("link", { name: "Discussions" })).toHaveAttribute("href", "/app/discussions");
    fireEvent.click(screen.getByRole("tab", { name: "Profil" }));
    expect(screen.getByRole("heading", { name: "Mon profil" })).toBeInTheDocument();
    expect(document.querySelector(".player-card--large")).toHaveTextContent("Alex Martin");
    expect(screen.getByRole("heading", { name: "Mes statistiques" })).toBeInTheDocument();
  });

  it("lance depuis les détails puis retourne au résumé après la fin", async () => {
    openWorkspace();
    fireEvent.click(screen.getByRole("button", { name: "Voir les détails du match" }));
    const details = await screen.findByRole("dialog", { name: /Foot à 5/ });
    fireEvent.click(within(details).getByRole("button", { name: "Lancer le match" }));
    expect(await screen.findByRole("timer", { name: "Temps de jeu" })).toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: "En direct" })).not.toBeInTheDocument();
    fireEvent.click(await screen.findByRole("button", { name: "Siffler la fin" }));
    const confirmation = await screen.findByRole("alertdialog", { name: "Siffler la fin du match ?" });
    fireEvent.click(within(confirmation).getByRole("button", { name: "Confirmer la fin" }));
    expect(await screen.findByRole("dialog", { name: "Prochain terrain" })).toHaveTextContent("MATCH TERMINÉ");
  });

  it("annonce séparément les absences de résultat et de prochain match", () => {
    localStorage.setItem("compo-matches", "[]");
    openWorkspace();
    expect(screen.getByText("Aucun prochain match prévu.")).toBeInTheDocument();
    expect(screen.getByText("Aucun match terminé pour le moment.")).toBeInTheDocument();
  });
});
