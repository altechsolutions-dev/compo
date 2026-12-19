import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PushNotificationsControl } from "./PushNotificationsControl";

const { supabaseFrom, supabaseUpsert, useAuthContext } = vi.hoisted(() => ({
  supabaseFrom: vi.fn(),
  supabaseUpsert: vi.fn(),
  useAuthContext: vi.fn(),
}));

vi.mock("../../hooks/useAuth/AuthContext", () => ({ useAuthContext }));
vi.mock("../../lib/supabase/supabase", () => ({
  supabase: { from: supabaseFrom },
}));

describe("PushNotificationsControl", () => {
  function setPermission(permission: NotificationPermission) {
    Object.defineProperty(Notification, "permission", {
      configurable: true,
      value: permission,
    });
  }

  const pushSubscription = {
    endpoint: "https://push.example.test/subscription-1",
    toJSON: () => ({ keys: { p256dh: "public-key", auth: "auth-key" } }),
    unsubscribe: vi.fn().mockResolvedValue(true),
  } as unknown as PushSubscription;

  const pushManager = {
    getSubscription: vi.fn().mockResolvedValue(null),
    subscribe: vi.fn().mockResolvedValue(pushSubscription),
  };

  const registration = {
    active: { state: "activated", scriptURL: "/dev-sw.js?dev-sw" },
    installing: null,
    waiting: null,
    pushManager,
  } as unknown as ServiceWorkerRegistration;

  const register = vi.fn().mockResolvedValue(registration);
  const getRegistration = vi.fn().mockResolvedValue(registration);

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("VITE_WEB_PUSH_PUBLIC_KEY", "A".repeat(87));
    useAuthContext.mockReturnValue({ session: { user: { id: "user-1" } } });
    supabaseFrom.mockReturnValue({ upsert: supabaseUpsert });
    supabaseUpsert.mockResolvedValue({ error: null });
    pushManager.getSubscription.mockResolvedValue(null);
    pushManager.subscribe.mockResolvedValue(pushSubscription);
    getRegistration.mockResolvedValue(registration);
    register.mockResolvedValue(registration);

    Object.defineProperty(window, "PushManager", {
      configurable: true,
      value: class PushManager {},
    });
    Object.defineProperty(window, "Notification", {
      configurable: true,
      value: {
        permission: "default",
        requestPermission: vi.fn().mockResolvedValue("granted"),
      },
    });
    Object.defineProperty(navigator, "serviceWorker", {
      configurable: true,
      value: {
        ready: Promise.resolve(registration),
        getRegistration,
        register,
      },
    });
  });

  it("crée l’abonnement navigateur et l’enregistre dans Supabase", async () => {
    render(<PushNotificationsControl />);

    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Activer les notifications" })).toBeEnabled(),
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Activer les notifications" }),
    );

    await waitFor(() =>
      expect(
        screen.getByText("Cet appareil recevra les alertes de match."),
      ).toBeInTheDocument(),
    );
    expect(pushManager.subscribe).toHaveBeenCalledWith(
      expect.objectContaining({
        userVisibleOnly: true,
        applicationServerKey: expect.any(Uint8Array),
      }),
    );
    expect(supabaseFrom).toHaveBeenCalledWith("push_subscriptions");
    expect(supabaseUpsert).toHaveBeenCalledWith(
      {
        user_id: "user-1",
        endpoint: pushSubscription.endpoint,
        p256dh: "public-key",
        auth: "auth-key",
      },
      { onConflict: "endpoint" },
    );
    expect(screen.getByRole("button", { name: "Désactiver" })).toBeEnabled();
  });

  it("affiche l’erreur MIME de l’enregistrement du worker sans rester bloqué", async () => {
    getRegistration.mockResolvedValue(null);
    register.mockRejectedValue(
      new Error(
        "Failed to register a ServiceWorker: The script has an unsupported MIME type ('text/html').",
      ),
    );
    Object.defineProperty(navigator, "serviceWorker", {
      configurable: true,
      value: {
        ready: Promise.resolve(registration),
        getRegistration,
        register,
      },
    });
    render(<PushNotificationsControl />);

    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Activer les notifications" })).toBeEnabled(),
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Activer les notifications" }),
    );

    expect(await screen.findByRole("status")).toHaveTextContent(
      "unsupported MIME type ('text/html')",
    );
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Activer les notifications" }),
      ).toBeEnabled(),
    );
    expect(register).toHaveBeenCalledWith("/dev-sw.js?dev-sw");
  });

  it("affiche le bandeau puis le retire après l’activation confirmée", async () => {
    render(<PushNotificationsControl variant="banner" />);

    const button = await screen.findByRole("button", { name: "Activer les notifications" });
    expect(screen.getByRole("region", { name: "Notifications de match" })).toBeInTheDocument();
    fireEvent.click(button);

    await waitFor(() => expect(supabaseUpsert).toHaveBeenCalled());
    await waitFor(() =>
      expect(screen.queryByRole("region", { name: "Notifications de match" })).not.toBeInTheDocument(),
    );
  });

  it("ne montre pas de bandeau pour un appareil déjà abonné et autorisé", async () => {
    setPermission("granted");
    pushManager.getSubscription.mockResolvedValue(pushSubscription);
    const { rerender } = render(<PushNotificationsControl />);
    expect(await screen.findByRole("button", { name: "Désactiver" })).toBeEnabled();
    rerender(<PushNotificationsControl variant="banner" />);
    expect(screen.queryByRole("region", { name: "Notifications de match" })).not.toBeInTheDocument();
  });

  it("affiche les instructions quand l’autorisation est bloquée même avec un ancien abonnement", async () => {
    setPermission("denied");
    vi.mocked(Notification.requestPermission).mockResolvedValue("denied");
    pushManager.getSubscription.mockResolvedValue(pushSubscription);
    render(<PushNotificationsControl variant="banner" />);

    fireEvent.click(await screen.findByRole("button", { name: "Activer les notifications" }));

    await waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent("réglages du navigateur"),
    );
    expect(pushSubscription.unsubscribe).not.toHaveBeenCalled();
    expect(pushManager.subscribe).not.toHaveBeenCalled();
    expect(screen.getByRole("region", { name: "Notifications de match" })).toBeInTheDocument();
  });

  it("réaffiche le bandeau au retour du navigateur après révocation de l’autorisation", async () => {
    setPermission("granted");
    pushManager.getSubscription.mockResolvedValue(pushSubscription);
    render(<PushNotificationsControl variant="banner" />);
    await waitFor(() => expect(pushManager.getSubscription).toHaveBeenCalledTimes(1));

    setPermission("denied");
    fireEvent.focus(window);

    expect(await screen.findByRole("button", { name: "Activer les notifications" })).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("notifications sont bloquées");
  });

  it("conserve le bandeau et affiche l’erreur si l’enregistrement échoue", async () => {
    supabaseUpsert.mockResolvedValue({ error: new Error("Connexion interrompue") });
    render(<PushNotificationsControl variant="banner" />);

    fireEvent.click(await screen.findByRole("button", { name: "Activer les notifications" }));

    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Connexion interrompue"));
    expect(screen.getByRole("button", { name: "Activer les notifications" })).toBeEnabled();
    expect(pushSubscription.unsubscribe).toHaveBeenCalled();
  });

  it("explique une configuration manquante au lieu de masquer le bandeau", async () => {
    vi.stubEnv("VITE_WEB_PUSH_PUBLIC_KEY", "");
    render(<PushNotificationsControl variant="banner" />);

    expect(await screen.findByRole("status")).toHaveTextContent("configuration Web Push");
    expect(screen.getByRole("button", { name: "Activer les notifications" })).toBeDisabled();
  });

  it("explique comment activer les notifications quand le navigateur ne les prend pas en charge", () => {
    Reflect.deleteProperty(window, "PushManager");
    render(<PushNotificationsControl variant="banner" />);

    expect(screen.getByRole("status")).toHaveTextContent("écran d’accueil");
    expect(screen.getByRole("button", { name: "Activer les notifications" })).toBeDisabled();
  });

  it("affiche le bandeau même si aucun service worker n’est encore enregistré", async () => {
    getRegistration.mockResolvedValue(undefined);
    render(<PushNotificationsControl variant="banner" />);

    expect(await screen.findByRole("button", { name: "Activer les notifications" })).toBeEnabled();
    expect(pushManager.getSubscription).not.toHaveBeenCalled();
  });

  it("affiche une erreur explicite si la vérification de l’abonnement échoue", async () => {
    pushManager.getSubscription.mockRejectedValue(new Error("Service indisponible"));
    render(<PushNotificationsControl variant="banner" />);

    expect(await screen.findByRole("status")).toHaveTextContent("Service indisponible");
    expect(screen.getByRole("button", { name: "Activer les notifications" })).toBeEnabled();
  });

  it("demande l’autorisation directement depuis le clic avant d’attendre le service worker", async () => {
    render(<PushNotificationsControl variant="banner" />);
    const button = await screen.findByRole("button", { name: "Activer les notifications" });
    getRegistration.mockClear();

    fireEvent.click(button);

    expect(Notification.requestPermission).toHaveBeenCalledTimes(1);
    expect(getRegistration).not.toHaveBeenCalled();
    await waitFor(() => expect(supabaseUpsert).toHaveBeenCalled());
  });
});
