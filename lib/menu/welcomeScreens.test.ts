import { describe, expect, it } from "vitest";

import {
  flattenWelcomeScreenUrls,
  normalizeWelcomeScreensInput,
  parseWelcomeRotateIntervalSec,
  parseWelcomeScreensJson,
  resolveWelcomeScreens,
  WELCOME_DEFAULT_ROTATE_INTERVAL_SEC,
  WELCOME_MAX_SCREENS,
} from "./welcomeScreens";

describe("welcomeScreens", () => {
  it("clamps rotate interval", () => {
    expect(parseWelcomeRotateIntervalSec(undefined)).toBe(WELCOME_DEFAULT_ROTATE_INTERVAL_SEC);
    expect(parseWelcomeRotateIntervalSec(15)).toBe(15);
    expect(parseWelcomeRotateIntervalSec(2)).toBe(5);
    expect(parseWelcomeRotateIntervalSec(999)).toBe(120);
    expect(parseWelcomeRotateIntervalSec("20")).toBe(20);
  });

  it("parses screensJson and caps count", () => {
    const many = Array.from({ length: WELCOME_MAX_SCREENS + 2 }, (_, i) => ({
      layoutPreset: i % 2 === 0 ? "fade" : "mosaic",
      imageUrls: [`/a${i}.jpg`],
    }));
    expect(parseWelcomeScreensJson(JSON.stringify(many))).toHaveLength(WELCOME_MAX_SCREENS);
  });

  it("falls back to legacy fields when screens empty", () => {
    const screens = resolveWelcomeScreens({
      screensJson: "[]",
      layoutPreset: "split_half",
      imageUrlsJson: JSON.stringify(["/a.jpg", "/b.jpg"]),
    });
    expect(screens).toEqual([{ layoutPreset: "split_half", imageUrls: ["/a.jpg", "/b.jpg"] }]);
  });

  it("prefers screensJson over legacy", () => {
    const screens = resolveWelcomeScreens({
      screensJson: JSON.stringify([
        { layoutPreset: "fade", imageUrls: ["/x.jpg"] },
        { layoutPreset: "mosaic", imageUrls: ["/a.jpg", "/b.jpg", "/c.jpg"] },
      ]),
      layoutPreset: "split_half",
      imageUrlsJson: JSON.stringify(["/legacy.jpg"]),
    });
    expect(screens).toHaveLength(2);
    expect(screens[0]?.layoutPreset).toBe("fade");
    expect(screens[1]?.layoutPreset).toBe("mosaic");
  });

  it("normalizes API input from screens or legacy", () => {
    expect(
      normalizeWelcomeScreensInput({
        layoutPreset: "fade",
        imageUrls: ["/a.jpg", "/a.jpg", "/b.jpg"],
      }),
    ).toEqual([{ layoutPreset: "fade", imageUrls: ["/a.jpg", "/b.jpg"] }]);

    expect(
      normalizeWelcomeScreensInput({
        screens: [
          { layoutPreset: "split_half", imageUrls: ["/1.jpg", "/2.jpg"] },
          { layoutPreset: "grid_four", imageUrls: ["/a.jpg", "/b.jpg", "/c.jpg", "/d.jpg"] },
        ],
      }),
    ).toHaveLength(2);
  });

  it("flattens unique urls across screens", () => {
    expect(
      flattenWelcomeScreenUrls([
        { layoutPreset: "fade", imageUrls: ["/a.jpg", "/b.jpg"] },
        { layoutPreset: "fade", imageUrls: ["/b.jpg", "/c.jpg"] },
      ]),
    ).toEqual(["/a.jpg", "/b.jpg", "/c.jpg"]);
  });
});
