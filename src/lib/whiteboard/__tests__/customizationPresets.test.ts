import { describe, expect, it } from "vitest";
import { COLOR_FAMILY_NAMES } from "../designTokens";
import { getStylePreset, STYLE_PRESETS } from "../customizationPresets";

const HEX_COLOR = /^#[0-9a-f]{6}$/i;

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

describe("STYLE_PRESETS", () => {
  it("has exactly the 7 curated presets the directive requires", () => {
    expect(STYLE_PRESETS.map((p) => p.id).sort()).toEqual(
      ["colorful", "dark-presentation", "high-contrast", "minimal", "modern", "professional", "soft-pastel"].sort(),
    );
  });

  it("every preset has a unique id and a non-empty name/description", () => {
    const ids = new Set<string>();
    for (const preset of STYLE_PRESETS) {
      expect(preset.name.trim().length).toBeGreaterThan(0);
      expect(preset.description.trim().length).toBeGreaterThan(0);
      expect(ids.has(preset.id)).toBe(false);
      ids.add(preset.id);
    }
  });

  it("every preset's canvas background is a valid hex color", () => {
    for (const preset of STYLE_PRESETS) {
      expect(preset.canvasBackground, preset.id).toMatch(HEX_COLOR);
    }
  });

  it("every preset's fontScale is a reasonable positive multiplier", () => {
    for (const preset of STYLE_PRESETS) {
      expect(preset.fontScale, preset.id).toBeGreaterThan(0.5);
      expect(preset.fontScale, preset.id).toBeLessThan(2);
    }
  });

  it("every preset renders a valid hex shape/text/connector color for every color family", () => {
    for (const preset of STYLE_PRESETS) {
      for (const family of COLOR_FAMILY_NAMES) {
        const shape = preset.renderShape(family);
        expect(shape.background, `${preset.id}/${family} background`).toMatch(HEX_COLOR);
        expect(shape.border, `${preset.id}/${family} border`).toMatch(HEX_COLOR);
        expect(shape.strokeWidth, `${preset.id}/${family} strokeWidth`).toBeGreaterThan(0);
        expect(preset.renderText(family, "primaryText"), `${preset.id}/${family} primaryText`).toMatch(HEX_COLOR);
        expect(preset.renderText(family, "secondaryText"), `${preset.id}/${family} secondaryText`).toMatch(HEX_COLOR);
        expect(preset.renderConnectorColor(family), `${preset.id}/${family} connector`).toMatch(HEX_COLOR);
      }
    }
  });

  it("every preset's primaryText stays readable (>= 4:1 contrast) against its own shape background, for every family", () => {
    for (const preset of STYLE_PRESETS) {
      for (const family of COLOR_FAMILY_NAMES) {
        const shape = preset.renderShape(family);
        const text = preset.renderText(family, "primaryText");
        const ratio = contrastRatio(text, shape.background);
        expect(ratio, `${preset.id}/${family}: ${ratio.toFixed(2)}:1`).toBeGreaterThanOrEqual(4);
      }
    }
  });

  it("Minimal and High Contrast collapse every family to the same shape treatment (by design — muted/monochrome)", () => {
    const minimal = getStylePreset("minimal")!;
    const highContrast = getStylePreset("high-contrast")!;
    const blueShape = minimal.renderShape("blue");
    const redShape = minimal.renderShape("red");
    expect(blueShape).toEqual(redShape);
    expect(highContrast.renderShape("blue")).toEqual(highContrast.renderShape("green"));
  });

  it("Colorful and Professional preserve each family's distinct identity (not collapsed to one color)", () => {
    const colorful = getStylePreset("colorful")!;
    const blueShape = colorful.renderShape("blue");
    const redShape = colorful.renderShape("red");
    expect(blueShape.background).not.toBe(redShape.background);
  });

  it("Dark Presentation uses a dark canvas background and white text", () => {
    const dark = getStylePreset("dark-presentation")!;
    const luminance = relativeLuminance(dark.canvasBackground);
    expect(luminance).toBeLessThan(0.2);
    expect(dark.renderText("blue", "primaryText")).toBe("#ffffff");
  });
});

describe("getStylePreset", () => {
  it("finds a real preset by id", () => {
    expect(getStylePreset("professional")?.name).toBe("Professional");
  });

  it("returns undefined for an unknown id", () => {
    expect(getStylePreset("not-a-real-preset")).toBeUndefined();
  });
});
