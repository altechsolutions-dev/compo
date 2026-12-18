import type { ReactNode } from "react";
import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import { WorkspaceLayout } from "../pages/WorkspaceLayout/WorkspaceLayout";
import { LiveMatchPage } from "../pages/LiveMatchPage/LiveMatchPage";
import { DiscussionsPage } from "../pages/DiscussionsPage/DiscussionsPage";
import { GuestMatchVotePage } from "../pages/GuestMatchVotePage/GuestMatchVotePage";
import { HomePage } from "../pages/HomePage/HomePage";
import { ClubPage } from "../pages/ClubPage/ClubPage";
import { ProfilePage } from "../pages/ProfilePage/ProfilePage";

function LegacyRoute({ destination }: { destination: string }) {
  const { search } = useLocation();
  const params = new URLSearchParams(search);
  if (destination === "live") {
    const id = params.get("match");
    params.delete("match");
    return <Navigate replace to={id ? `/app/matches/${encodeURIComponent(id)}/live?${params}` : "/app/club"} />;
  }
  if (destination === "players") params.set("section", "players");
  return <Navigate replace to={`/app/club?${params}`} />;
}

type AppRouterProps = {
  authLoading: boolean;
  isConnected: boolean;
  hasSupabase: boolean;
  loginPage: ReactNode;
  consentPage: ReactNode;
};

function RouteLoading() {
  return (
    <div
      className="grid min-h-svh place-items-center text-sm text-(--text-secondary)"
      role="status"
    >
      Chargement de votre espace…
    </div>
  );
}

export function AppRouter({
  authLoading,
  isConnected,
  hasSupabase,
  loginPage,
  consentPage,
}: AppRouterProps) {
  const location = useLocation();
  const inviteCode = new URLSearchParams(location.search).get("invite")?.trim();
  const authenticatedDestination = inviteCode
    ? `/app/home?invite=${encodeURIComponent(inviteCode)}`
    : "/app/home";
  const routeLoading = <RouteLoading />;

  return (
    <Routes>
      <Route path="/vote" element={<GuestMatchVotePage />} />
      <Route
        path="/"
        element={
          authLoading ? (
            routeLoading
          ) : isConnected ? (
            <Navigate to={authenticatedDestination} replace />
          ) : (
            loginPage
          )
        }
      />
      <Route
        path="/app"
        element={
          authLoading ? (
            routeLoading
          ) : isConnected ? (
            <WorkspaceLayout />
          ) : (
            <Navigate to={`/${location.search}`} replace />
          )
        }
      >
        <Route index element={<Navigate to={`home${location.search}`} replace />} />
        <Route path="home" element={<HomePage />} />
        <Route path="club" element={<ClubPage />} />
        <Route path="profile" element={<ProfilePage />} />
        <Route path="matches" element={<LegacyRoute destination="matches" />} />
        <Route path="live" element={<LegacyRoute destination="live" />} />
        <Route path="matches/:matchId/live" element={<LiveMatchPage />} />
        <Route path="discussions" element={<DiscussionsPage />} />
        <Route path="organizations" element={<LegacyRoute destination="players" />} />
        <Route path="*" element={<Navigate to={`/app/home${location.search}`} replace />} />
      </Route>
      <Route
        path="/oauth/consent"
        element={authLoading && hasSupabase ? routeLoading : consentPage}
      />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
