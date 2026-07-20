import { describe, expect, it } from "vitest";
import {
  COLOR_FAMILIES,
  COLOR_FAMILY_NAMES,
  CONNECTOR_PRESETS,
  SHAPE_PRESETS,
  SPACING,
  TYPOGRAPHY,
} from "../designTokens";

const HEX_COLOR = /^#[0-9a-f]{6}$/i;

/** Relative luminance per WCAG, used for a real contrast-ratio check below. */
function relativeLuminance(hex: string): number {
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(1 + i, 3 + i), 16) / 255);
  const channel = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const [rl, gl, bl] = [r, g, b].map(channel);
  return 0.2126 * rl + 0.7152 * gl + 0.0722 * bl;
}

function contrastRatio(hexA: string, hexB: string): number {
  const lA = relativeLuminance(hexA);
  const lB = relativeLuminance(hexB);
  const lighter = Math.max(lA, lB);
  const darker = Math.min(lA, lB);
  return (lighter + 0.05) / (darker + 0.05);
}

describe("TYPOGRAPHY", () => {
  it("every token has a positive font size", () => {
    for (const [name, token] of Object.entries(TYPOGRAPHY)) {
      expect(token.fontSize, name).toBeGreaterThan(0);
    }
  });

  it("displayTitle is the largest token and badge is the smallest", () => {
    const sizes = Object.values(TYPOGRAPHY).map((t) => t.fontSize);
    expect(TYPOGRAPHY.displayTitle.fontSize).toBe(Math.max(...sizes));
    expect(TYPOGRAPHY.badge.fontSize).toBe(Math.min(...sizes));
  });

  it("every token uses a valid Excalidraw font family (1, 2, or 3)", () => {
    for (const [name, token] of Object.entries(TYPOGRAPHY)) {
      expect([1, 2, 3], name).toContain(token.fontFamily);
    }
  });
});

describe("SPACING", () => {
  it("every value is a positive integer", () => {
    for (const [name, value] of Object.entries(SPACING)) {
      expect(value, name).toBeGreaterThan(0);
      expect(Number.isInteger(value), name).toBe(true);
    }
  });

  it("cardGap is smaller than sectionGap", () => {
    expect(SPACING.cardGap).toBeLessThan(SPACING.sectionGap);
  });
});

describe("COLOR_FAMILIES", () => {
  it("has an entry for every declared family name", () => {
    for (const name of COLOR_FAMILY_NAMES) {
      expect(COLOR_FAMILIES[name]).toBeDefined();
    }
  });

  it("every color value is a valid 6-digit hex color", () => {
    for (const [name, family] of Object.entries(COLOR_FAMILIES)) {
      for (const [role, value] of Object.entries(family)) {
        expect(value, `${name}.${role}`).toMatch(HEX_COLOR);
      }
    }
  });

  it("primaryText has at least 4.5:1 contrast against background (WCAG AA for normal text)", () => {
    for (const [name, family] of Object.entries(COLOR_FAMILIES)) {
      const ratio = contrastRatio(family.primaryText, family.background);
      expect(ratio, `${name}: ${ratio.toFixed(2)}:1`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("secondaryText has at least 3:1 contrast against background (WCAG AA for large/secondary text)", () => {
    for (const [name, family] of Object.entries(COLOR_FAMILIES)) {
      const ratio = contrastRatio(family.secondaryText, family.background);
      expect(ratio, `${name}: ${ratio.toFixed(2)}:1`).toBeGreaterThanOrEqual(3);
    }
  });

  it("border is distinguishable from background (not an identical color)", () => {
    for (const [name, family] of Object.entries(COLOR_FAMILIES)) {
      expect(family.border, name).not.toBe(family.background);
    }
  });
});

describe("SHAPE_PRESETS", () => {
  it("every preset references a real color family", () => {
    for (const [name, preset] of Object.entries(SHAPE_PRESETS)) {
      expect(COLOR_FAMILY_NAMES, name).toContain(preset.colorFamily);
    }
  });

  it("every preset has a positive stroke width and roughness in Excalidraw's valid 0-2 range", () => {
    for (const [name, preset] of Object.entries(SHAPE_PRESETS)) {
      expect(preset.strokeWidth, name).toBeGreaterThan(0);
      expect(preset.roughness, name).toBeGreaterThanOrEqual(0);
      expect(preset.roughness, name).toBeLessThanOrEqual(2);
    }
  });
});

describe("CONNECTOR_PRESETS", () => {
  it("every preset references a real color family", () => {
    for (const [name, preset] of Object.entries(CONNECTOR_PRESETS)) {
      expect(COLOR_FAMILY_NAMES, name).toContain(preset.colorFamily);
    }
  });

  it("every preset has a positive stroke width", () => {
    for (const [name, preset] of Object.entries(CONNECTOR_PRESETS)) {
      expect(preset.strokeWidth, name).toBeGreaterThan(0);
    }
  });
});
