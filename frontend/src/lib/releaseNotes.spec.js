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

  it("includes the current release note for the OI alert threshold layout", () => {
    expect(RELEASE_NOTES[0].version).toBe(APP_VERSION);
    expect(RELEASE_NOTES[0].user.join(" ")).toContain("threshold");
  });
});
