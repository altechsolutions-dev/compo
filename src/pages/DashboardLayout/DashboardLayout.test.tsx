import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { DashboardLayout } from "./DashboardLayout";

describe("DashboardLayout", () => {
  it("affiche la page Matchs et propose la navigation vers le club", () => {
    render(
      <MemoryRouter initialEntries={["/app/home"]}>
        <Routes>
          <Route
            path="/app/*"
            element={
              <DashboardLayout
                organization="Les Panthères"
                organizationMemberCount={4}
                avatarLabel="AM"
                isSignedIn
                canShareInvite
                canInstall={false}
                onNavigate={vi.fn()}
                onChooseOrganization={vi.fn()}
                onShareInvite={vi.fn()}
                onJoinWithCode={vi.fn()}
                onSignOut={vi.fn()}
                onInstall={vi.fn()}
                isSynchronized
              >
                <div />
              </DashboardLayout>
            }
          />
        </Routes>
      </MemoryRouter>,
    );

    expect(screen.getByRole("tab", { name: /Accueil/ })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(screen.getByRole("tab", { name: /Club/ })).toHaveAttribute(
      "aria-selected",
      "false",
    );
  });

  it("garde le contexte Club sans onglet Live sur un match en direct", () => {
    render(
      <MemoryRouter initialEntries={["/app/matches/match-1/live"]}>
        <Routes>
          <Route
            path="/app/*"
            element={
              <DashboardLayout
                organization="Les Panthères"
                organizationMemberCount={4}
                avatarLabel="AM"
                isSignedIn
                canShareInvite
                canInstall={false}
                onNavigate={vi.fn()}
                onChooseOrganization={vi.fn()}
                onShareInvite={vi.fn()}
                onJoinWithCode={vi.fn()}
                onSignOut={vi.fn()}
                onInstall={vi.fn()}
                isSynchronized
              >
                <div />
              </DashboardLayout>
            }
          />
        </Routes>
      </MemoryRouter>,
    );

    expect(screen.queryByRole("tab", { name: "En direct" })).not.toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /Club/ })).toHaveAttribute(
      "aria-selected",
      "true",
    );
  });
});
