import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import {
  Link,
  MemoryRouter,
  Route,
  Routes,
  useOutletContext,
} from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ClubPage } from "../ClubPage/ClubPage";
import { WorkspaceLayout } from "./WorkspaceLayout";
import type { WorkspaceRouteContext } from "./WorkspaceRouteContext";

vi.mock("../../lib/supabase/supabase", () => ({ supabase: null }));
vi.mock("../../components/PushNotificationsControl/PushNotificationsControl", () => ({
  PushNotificationsControl: ({ variant }: { variant?: string }) => (
    <section aria-label="Notifications de match">{variant}</section>
  ),
}));
vi.mock("../../hooks/useAuth/AuthContext", () => ({
  useAuthContext: () => ({
    session: null,
    authLoading: false,
    pendingInviteCode: "",
    createOrganizationIntentReady: false,
    setPendingCreateOrganization: vi.fn(),
    setPendingInviteCode: vi.fn(),
    setCreateOrganizationIntentReady: vi.fn(),
    setAuthNotice: vi.fn(),
    setAuthMode: vi.fn(),
    signOut: vi.fn(),
  }),
}));

function HomeActions() {
  const context = useOutletContext<WorkspaceRouteContext>();
  return (
    <>
      <button onClick={() => context.onOpenMatch("match-1")}>Ouvrir le match</button>
      <button onClick={context.onCreateMatch}>Nouveau match</button>
      <Link to="/app/club?match=match-1">Lien vers le match</Link>
    </>
  );
}

function renderWorkspace(route = "/app/home") {
  return render(
    <MemoryRouter initialEntries={[route]}>
      <Routes>
        <Route path="/app" element={<WorkspaceLayout />}>
          <Route path="home" element={<HomeActions />} />
          <Route path="club" element={<ClubPage />} />
          <Route path="profile" element={<h1>Mon profil</h1>} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
}

async function expectOpenDrawer() {
  await waitFor(() => expect(screen.getByRole("dialog")).toHaveClass("is-open"));
  expect(document.body.style.overflow).toBe("hidden");
}

async function expectClosedDrawer() {
  await waitFor(() =>
    expect(screen.queryByRole("dialog", { hidden: true })).not.toBeInTheDocument(),
  );
  expect(document.body.style.overflow).not.toBe("hidden");
  expect(document.documentElement.style.overflow).not.toBe("hidden");
}

beforeEach(() => {
  localStorage.setItem("compo-matches", JSON.stringify([{
    id: "match-1",
    date: "2030-06-15",
    time: "19:30",
    venue: "Terrain de test",
    maxPlayers: 10,
    attendees: [],
    status: "scheduled",
  }]));
});

describe("WorkspaceLayout et navigation des drawers", () => {
  it("garde le bandeau d’activation sur chaque onglet", () => {
    renderWorkspace();
    for (const tab of ["Accueil", "Club", "Profil"]) {
      fireEvent.click(screen.getByRole("tab", { name: new RegExp(tab) }));
      expect(screen.getByRole("region", { name: "Notifications de match" })).toHaveTextContent("banner");
    }
  });

  it.each(["Ouvrir le match", "Nouveau match"])(
    "ferme le drawer « %s » en changeant d’onglet sans le rouvrir au retour",
    async (action) => {
      renderWorkspace();
      fireEvent.click(screen.getByRole("button", { name: action }));
      await expectOpenDrawer();

      fireEvent.click(screen.getByRole("tab", { name: /Profil/ }));
      expect(screen.getByRole("heading", { name: "Mon profil" })).toBeInTheDocument();
      await expectClosedDrawer();

      fireEvent.click(screen.getByRole("tab", { name: /Accueil/ }));
      expect(screen.queryByRole("dialog", { hidden: true })).not.toBeInTheDocument();
    },
  );

  it("ferme le match quand on passe de l’historique à l’effectif", async () => {
    renderWorkspace("/app/club?match=match-1");
    await expectOpenDrawer();

    fireEvent.click(screen.getByRole("button", { name: "Effectif" }));
    await expectClosedDrawer();
    fireEvent.click(screen.getByRole("button", { name: "Historique" }));
    expect(screen.queryByRole("dialog", { hidden: true })).not.toBeInTheDocument();
  });

  it.each([true, false])(
    "conserve l’ouverture depuis un lien de match (arrivée initiale : %s)",
    async (initial) => {
      renderWorkspace(initial ? "/app/club?match=match-1" : "/app/home");
      if (!initial) fireEvent.click(screen.getByRole("link", { name: "Lien vers le match" }));
      await expectOpenDrawer();
      expect(screen.getByRole("dialog")).toHaveTextContent("Terrain de test");
    },
  );
});
