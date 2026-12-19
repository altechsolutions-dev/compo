import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Outlet, useLocation } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { AppRouter } from "./AppRouter";

vi.mock("../pages/WorkspaceLayout/WorkspaceLayout", () => ({
  WorkspaceLayout: () => {
    const location = useLocation();
    return (
      <>
        <output data-testid="location">
          {location.pathname}
          {location.search}
        </output>
        <Outlet />
      </>
    );
  },
}));

vi.mock("../pages/MatchesPage/MatchesPage", () => ({
  MatchesPage: () => <div>Matches</div>,
}));
vi.mock("../pages/HomePage/HomePage", () => ({
  HomePage: () => <div>Accueil du club</div>,
}));
vi.mock("../pages/ClubPage/ClubPage", () => ({
  ClubPage: () => <div>Matchs et effectif du club</div>,
}));
vi.mock("../pages/ProfilePage/ProfilePage", () => ({
  ProfilePage: () => <div>Profil joueur</div>,
}));

vi.mock("../pages/OrganizationPage/OrganizationPage", () => ({
  OrganizationPage: () => <div>Clubs</div>,
}));

vi.mock("../pages/LiveMatchPage/LiveMatchPage", () => ({
  LiveMatchPage: () => <div>Tableau du match en direct</div>,
}));

vi.mock("../pages/DiscussionsPage/DiscussionsPage", () => ({
  DiscussionsPage: () => <div>Discussions du match</div>,
}));

vi.mock("../pages/GuestMatchVotePage/GuestMatchVotePage", () => ({
  GuestMatchVotePage: () => <div>Vote invité</div>,
}));

function LoginLocation() {
  const location = useLocation();
  return (
    <output data-testid="login-location">
      {location.pathname}
      {location.search}
    </output>
  );
}

describe("AppRouter", () => {
  it.each([
    ["/app?invite=ABC123", "/app/home?invite=ABC123"],
    ["/app/matches?match=match-1&invite=ABC123", "/app/club?match=match-1&invite=ABC123"],
    ["/app/organizations?invite=ABC123", "/app/club?invite=ABC123&section=players"],
    ["/app/live?match=match-1", "/app/matches/match-1/live"],
  ])("conserve le contexte de l’ancien lien %s", async (source, destination) => {
    render(<MemoryRouter initialEntries={[source]}>
      <AppRouter authLoading={false} isConnected hasSupabase loginPage={null} consentPage={null} />
    </MemoryRouter>);
    await waitFor(() => expect(screen.getByTestId("location")).toHaveTextContent(destination));
  });

  it("ouvre la page live dans le workspace authentifié", () => {
    render(
      <MemoryRouter initialEntries={["/app/live?match=match-1"]}>
        <AppRouter
          authLoading={false}
          isConnected
          hasSupabase
          loginPage={null}
          consentPage={null}
        />
      </MemoryRouter>,
    );

    expect(screen.getByText("Tableau du match en direct")).toBeInTheDocument();
  });

  it("ouvre la page Discussions dans le workspace authentifié", () => {
    render(
      <MemoryRouter initialEntries={["/app/discussions?match=match-1"]}>
        <AppRouter
          authLoading={false}
          isConnected
          hasSupabase
          loginPage={null}
          consentPage={null}
        />
      </MemoryRouter>,
    );

    expect(screen.getByText("Discussions du match")).toBeInTheDocument();
  });

  it.each([false, true])(
    "ouvre le vote invité sans connexion (authLoading=%s)",
    (authLoading) => {
      render(
        <MemoryRouter initialEntries={["/vote?token=secret"]}>
          <AppRouter
            authLoading={authLoading}
            isConnected={false}
            hasSupabase
            loginPage={null}
            consentPage={null}
          />
        </MemoryRouter>,
      );

      expect(screen.getByText("Vote invité")).toBeInTheDocument();
    },
  );

  it("conserve le code d’invitation lors de la redirection d’une session active", async () => {
    render(
      <MemoryRouter initialEntries={["/?invite=ABC123"]}>
        <AppRouter
          authLoading={false}
          isConnected
          hasSupabase
          loginPage={null}
          consentPage={null}
        />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("location")).toHaveTextContent(
        "/app/home?invite=ABC123",
      );
    });
  });

  it("conserve le code d’invitation lorsque la garde renvoie vers la connexion", async () => {
    render(
      <MemoryRouter initialEntries={["/app/matches?invite=ABC123"]}>
        <AppRouter
          authLoading={false}
          isConnected={false}
          hasSupabase
          loginPage={<LoginLocation />}
          consentPage={null}
        />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("login-location")).toHaveTextContent(
        "/?invite=ABC123",
      );
    });
  });
});
