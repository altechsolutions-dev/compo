import { render, screen } from "@testing-library/react";
import { MemoryRouter, Outlet, Route, Routes } from "react-router-dom";
import { describe, expect, it } from "vitest";
import type { WorkspaceRouteContext } from "../WorkspaceLayout/WorkspaceRouteContext";
import { ProfilePage } from "./ProfilePage";

function renderProfile(overrides: Partial<WorkspaceRouteContext> = {}) {
  const context = {
    organizationId: "club", organization: "Mon club", currentAttendeeId: "me",
    members: [{ user_id: "me", display_name: "Mon joueur" }], playerStats: [],
    isSynchronized: true, isLoadingOrganizations: false, isLoadingPlayerStats: false,
    playerStatsNotice: "", ...overrides,
  };
  render(<MemoryRouter initialEntries={["/profile"]}>
    <Routes>
      <Route element={<Outlet context={context} />}>
        <Route path="profile" element={<ProfilePage />} />
      </Route>
    </Routes>
  </MemoryRouter>);
}

describe("ProfilePage", () => {
  it("annonce le chargement sans montrer une fiche vide", () => {
    renderProfile({ isLoadingPlayerStats: true });
    expect(screen.getByRole("status")).toHaveTextContent("Chargement de votre fiche");
    expect(screen.queryByText("Mes statistiques")).not.toBeInTheDocument();
  });

  it("distingue un compte sans fiche personnelle des autres joueurs", () => {
    renderProfile({ currentAttendeeId: "not-a-player" });
    expect(screen.getByText("Vous n’avez pas de fiche joueur dans ce club.")).toBeInTheDocument();
    expect(screen.queryByText("Mon joueur")).not.toBeInTheDocument();
  });

  it("annonce une erreur sans inventer de note ni de compteurs", () => {
    renderProfile({ playerStatsNotice: "Impossible de charger les statistiques." });
    expect(screen.getByRole("alert")).toHaveTextContent("Impossible de charger");
    expect(screen.getByLabelText("Note globale : indisponible")).toHaveTextContent("-");
    expect(screen.getAllByRole("definition").every((entry) => entry.textContent === "—")).toBe(true);
  });

  it("affiche un tiret pour un joueur sans match joué", () => {
    renderProfile({
      playerStats: [{
        user_id: "me",
        overall_rating: 51,
        matches_played: 0,
        wins: 0,
        draws: 0,
        losses: 0,
        man_of_the_match_count: 0,
        best_scorer_count: 0,
        best_defender_count: 0,
        best_goalkeeper_count: 0,
        goals: 0,
      }],
    });
    expect(screen.getByLabelText("Note globale : indisponible")).toHaveTextContent("-");
  });
});
