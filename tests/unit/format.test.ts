import { describe, expect, it } from "vitest";
import { formatDistance, formatDuration, formatRelativeDate } from "@/lib/format";

describe("formatDistance", () => {
  it("formats metric", () => {
    expect(formatDistance(null)).toBe("—");
    expect(formatDistance(0)).toBe("0 km");
    expect(formatDistance(850)).toBe("850 m");
    expect(formatDistance(4321)).toBe("4.3 km");
    expect(formatDistance(83_350)).toBe("83 km");
  });
  it("formats imperial", () => {
    expect(formatDistance(100, "imperial")).toBe("328 ft");
    expect(formatDistance(8046.72, "imperial")).toBe("5.0 mi");
    expect(formatDistance(83_350, "imperial")).toBe("52 mi");
  });
});

describe("formatDuration", () => {
  it("formats minutes and hours", () => {
    expect(formatDuration(null)).toBe("—");
    expect(formatDuration(600)).toBe("10 min");
    expect(formatDuration(3600)).toBe("1 h");
    expect(formatDuration(6000)).toBe("1 h 40 min");
  });
});

describe("formatRelativeDate", () => {
  const now = new Date("2026-11-22T12:00:00Z");
  it("uses relative words for recent dates", () => {
    expect(formatRelativeDate(new Date("2026-11-22T08:00:00Z"), now)).toBe("today");
    expect(formatRelativeDate(new Date("2026-11-21T08:00:00Z"), now)).toBe("yesterday");
    expect(formatRelativeDate(new Date("2026-11-18T08:00:00Z"), now)).toBe("4 days ago");
  });
});
