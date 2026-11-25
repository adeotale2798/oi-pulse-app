import { api, clearAdminAuth, clearGuestAuth, persistGuestAuth } from "@/lib/api";

describe("member session persistence", () => {
  beforeEach(() => {
    sessionStorage.clear();
    localStorage.clear();
    window.history.replaceState({}, "", "/dashboard");
  });

  afterEach(() => {
    clearAdminAuth({ clearRemember: true });
    clearGuestAuth();
  });

  it("restores the persisted member token in the legacy auth header after a tab restart", async () => {
    persistGuestAuth({
      token: "member-session-token",
      name: "Returning Member",
      expiresInSeconds: 30 * 24 * 60 * 60,
    });
    sessionStorage.clear();

    let outgoingConfig;
    const response = await api.get("/auth/state", {
      adapter: async (config) => {
        outgoingConfig = config;
        return {
          data: { is_member: true },
          status: 200,
          statusText: "OK",
          headers: {},
          config,
        };
      },
    });

    expect(localStorage.getItem("oi_guest_token")).toBe("member-session-token");
    expect(outgoingConfig.headers.get("X-Guest-Token")).toBe("member-session-token");
    expect(response.data.is_member).toBe(true);
  });

  it("clears an expired Admin session token and prompts AuthGate to refresh", async () => {
    sessionStorage.setItem("oi_admin_token", "expired-session");
    localStorage.setItem("oi_admin_remember_token", "remember-session");
    const refreshAuth = jest.fn();
    window.addEventListener("oi-admin-session-expired", refreshAuth);
    const adapter = async (config) => {
      const error = new Error("Request failed with status code 401");
      error.config = config;
      error.response = {
        status: 401,
        data: { detail: "Admin only" },
        config,
        headers: {},
      };
      throw error;
    };

    await expect(api.get("/admin/indices", { adapter })).rejects.toMatchObject({
      response: { status: 401 },
    });

    expect(sessionStorage.getItem("oi_admin_token")).toBeNull();
    expect(localStorage.getItem("oi_admin_remember_token")).toBe("remember-session");
    expect(refreshAuth).toHaveBeenCalledTimes(1);
    window.removeEventListener("oi-admin-session-expired", refreshAuth);
  });
});
