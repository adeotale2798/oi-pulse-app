import { APP_VERSION } from "@/lib/appVersion";
import { RELEASE_NOTES } from "@/lib/releaseNotes";

describe("release notes", () => {
  it("includes the current product version first and retains the V23.02 notes", () => {
    expect(RELEASE_NOTES[0].version).toBe(APP_VERSION);
    expect(RELEASE_NOTES.some((release) => release.version === "23.02")).toBe(true);
    expect(RELEASE_NOTES[0].user.length).toBeGreaterThan(0);
  });

  it.each(["24.53", "24.54", "24.55"])("includes the V%s release notes", (version) => {
    expect(RELEASE_NOTES.some((release) => release.version === version)).toBe(true);
  });

  it("includes the current release note for reopened Auto RM positions", () => {
    expect(RELEASE_NOTES[0].version).toBe(APP_VERSION);
    expect(RELEASE_NOTES[0].user.join(" ")).toContain("closed and reopened");
  });

  it("retains the V24.66 Kite rate-limiting note", () => {
    const queueRelease = RELEASE_NOTES.find((release) => release.version === "24.66");
    expect(queueRelease.user.join(" ")).toContain("rate-limits");
  });
});
