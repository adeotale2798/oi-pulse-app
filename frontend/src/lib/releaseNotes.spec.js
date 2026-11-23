import { APP_VERSION } from "@/lib/appVersion";
import { RELEASE_NOTES } from "@/lib/releaseNotes";

describe("release notes", () => {
  it("includes the current product version first and retains the V23.02 notes", () => {
    expect(RELEASE_NOTES[0].version).toBe(APP_VERSION);
    expect(RELEASE_NOTES.some((release) => release.version === "23.02")).toBe(true);
    expect(RELEASE_NOTES[0].user.length).toBeGreaterThan(0);
  });
});
