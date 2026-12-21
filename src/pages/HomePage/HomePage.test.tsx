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

  it("affiche les matchs programmés passés par ordre chronologique", () => {
    localStorage.setItem("compo-matches", JSON.stringify([
      next,
      { ...next, id: "past", venue: "Terrain passé", date: "2020-06-12" },
    ]));
    openWorkspace();
    expect(screen.getByRole("region", { name: "Prochain match" })).toHaveTextContent("Terrain passé");
    expect(screen.getByRole("region", { name: "Les matchs suivants" })).toHaveTextContent("Prochain terrain");
  });

  it("ouvre Club sur l’effectif, réserve l’historique aux matchs terminés et ouvre le profil", async () => {
    openWorkspace();
    fireEvent.click(screen.getByRole("tab", { name: /Club/ }));
    expect(screen.getByLabelText("Effectif du club")).toHaveTextContent("Alex Martin");
    expect(screen.getByRole("link", { name: "Discussions" })).toHaveAttribute("href", "/app/discussions");
    expect(screen.queryByText("Prochain terrain")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Historique" }));
    expect(screen.getByRole("region", { name: "Historique des matchs" })).toHaveTextContent("Dernier terrain");
    expect(screen.queryByText("Prochain terrain")).not.toBeInTheDocument();
    expect(screen.queryByText("Terrain suivant")).not.toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "Filtrer les matchs" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Créer un match" })).not.toBeInTheDocument();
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

  it("ouvre directement l’historique et trie seulement les matchs terminés du plus récent au plus ancien", async () => {
    localStorage.setItem("compo-matches", JSON.stringify([
      next,
      { ...next, id: "older", venue: "Ancien terrain", date: "2019-06-12", status: "finished" },
      { ...next, id: "cancelled", venue: "Terrain annulé", status: "cancelled" },
      { ...next, id: "latest", venue: "Dernier terrain", date: "2020-06-12", status: "finished" },
      { ...next, id: "live", venue: "Terrain en direct", status: "in_progress" },
    ]));
    openWorkspace("/app/club?section=history");

    const history = screen.getByRole("region", { name: "Historique des matchs" });
    expect(within(history).getAllByRole("heading", { level: 3 }).map((heading) => heading.textContent))
      .toEqual(["Dernier terrain", "Ancien terrain"]);
    expect(screen.getByRole("button", { name: "Historique" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("heading", { name: "L’historique du club" })).toBeInTheDocument();
    expect(screen.getByText(/2 MATCHS TERMINÉS/)).toBeInTheDocument();

    fireEvent.click(within(history).getAllByRole("button", { name: "Voir le résumé" })[0]);
    expect(await screen.findByRole("dialog")).toHaveTextContent("Dernier terrain");
  });

  it("affiche un historique vide sans y déplacer les matchs à venir", () => {
    localStorage.setItem("compo-matches", JSON.stringify([next]));
    openWorkspace("/app/club?section=history");

    expect(screen.getByRole("region", { name: "Historique des matchs" })).toHaveTextContent("Aucun match terminé pour le moment.");
    expect(screen.queryByText("Prochain terrain")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("tab", { name: /Accueil/ }));
    expect(screen.getByRole("region", { name: "Prochain match" })).toHaveTextContent("Prochain terrain");
    fireEvent.click(screen.getByRole("tab", { name: /Club/ }));
    expect(screen.getByLabelText("Effectif du club")).toBeInTheDocument();
  });

  it("annonce séparément les absences de résultat et de prochain match", () => {
    localStorage.setItem("compo-matches", "[]");
    openWorkspace();
    expect(screen.getByText("Aucun prochain match prévu.")).toBeInTheDocument();
    expect(screen.getByText("Aucun match terminé pour le moment.")).toBeInTheDocument();
  });
});
