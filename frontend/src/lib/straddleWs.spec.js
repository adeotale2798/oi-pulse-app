import { connectStraddleWS } from "./straddleWs";

describe("connectStraddleWS auth", () => {
  let originalWebSocket;
  let socket;
  let webSocketSpy;
  let logSpy;

  beforeEach(() => {
    originalWebSocket = global.WebSocket;
    sessionStorage.clear();
    localStorage.clear();
    socket = { close: jest.fn() };
    webSocketSpy = jest.fn(() => socket);
    global.WebSocket = webSocketSpy;
    logSpy = jest.spyOn(console, "log").mockImplementation(() => {});
  });

  afterEach(() => {
    global.WebSocket = originalWebSocket;
    jest.restoreAllMocks();
  });

  it("sends a guest token for an approved guest and redacts it in logs", () => {
    localStorage.setItem("oi_guest_token", "guest-session-secret");

    const connection = connectStraddleWS(
      "NIFTY",
      {},
      jest.fn(),
      null,
      null,
      { allowDuringQuiescent: true },
    );

    const url = new URL(webSocketSpy.mock.calls[0][0]);
    expect(url.href).not.toContain("guest-session-secret");
    expect(url.searchParams.has("guest_token")).toBe(false);
    expect(url.searchParams.has("admin_token")).toBe(false);
    expect(webSocketSpy.mock.calls[0][1]).toEqual([
      "straddle-auth",
      "guest.guest-session-secret",
    ]);
    expect(JSON.stringify(logSpy.mock.calls)).not.toContain("guest-session-secret");
    connection.stop();
  });

  it("sends only the Admin token when both role tokens are stored", () => {
    sessionStorage.setItem("oi_admin_token", "admin-session-secret");
    localStorage.setItem("oi_guest_token", "guest-session-secret");

    const connection = connectStraddleWS(
      "NIFTY",
      {},
      jest.fn(),
      null,
      null,
      { allowDuringQuiescent: true },
    );

    const url = new URL(webSocketSpy.mock.calls[0][0]);
    expect(url.href).not.toContain("admin-session-secret");
    expect(url.searchParams.has("admin_token")).toBe(false);
    expect(url.searchParams.has("guest_token")).toBe(false);
    expect(webSocketSpy.mock.calls[0][1]).toEqual([
      "straddle-auth",
      "admin.admin-session-secret",
    ]);
    expect(JSON.stringify(logSpy.mock.calls)).not.toContain("admin-session-secret");
    connection.stop();
  });
});
