/**
 * Phase 14 - deterministic whiteboard-scene-to-search-text extraction.
 * Unlike page content (which already has a canonical
 * `extractPlainText`/`page_contents.plain_text`, reused as-is - see
 * `searchIndexing.ts`), whiteboards have no existing text extractor,
 * so this is genuinely new, narrowly scoped code.
 *
 * A single pass over non-deleted elements, reading only `.type`,
 * `.text`, `.name`, `.containerId`, and `.isDeleted` - never `.id`,
 * `.frameId`, `.groupIds`, `.boundElements`, `.link`,
 * `.x`/`.y`/`.width`/`.height`/`.angle`/`.version`/`.versionNonce`, or
 * `.customData`. Page-link privacy falls out of this by construction:
 * a page-link card's *visible* title is an ordinary bound-text element
 * (captured normally), and the raw `nexanote://page/<uuid>` URI lives
 * only in `.link`, a field this module never reads.
 */

export interface WhiteboardSearchElement {
  type: string;
  text?: string | null;
  name?: string | null;
  containerId?: string | null;
  isDeleted?: boolean;
}

export interface WhiteboardExtractedText {
  /** Free-standing text, shape-bound labels (including page-link card titles, decision-branch Yes/No/custom labels, connector labels, sticky notes, component text) - the primary searchable content. */
  body: string;
  /** Frame names/titles only - organizational metadata, kept separate from `body` so future ranking can weight it differently. */
  metadataText: string;
}

const EMPTY: WhiteboardExtractedText = { body: "", metadataText: "" };

/**
 * Returns `{ body: "", metadataText: "" }` (never throws) for a
 * malformed/non-array `elements` value - an invalid or partially
 * corrupt scene must never crash indexing. Extraction never mutates
 * or "repairs" the input.
 */
export function extractWhiteboardSearchText(elements: unknown): WhiteboardExtractedText {
  if (!Array.isArray(elements)) return EMPTY;

  const bodyLines: string[] = [];
  const metadataLines: string[] = [];
  const seenBodyText = new Set<string>();

  for (const raw of elements as WhiteboardSearchElement[]) {
    if (!raw || typeof raw !== "object" || raw.isDeleted) continue;
    const type = raw.type;

    if (type === "text") {
      const text = typeof raw.text === "string" ? raw.text.trim() : "";
      if (text.length === 0) continue;
      // A bound text's own element and its container are two separate
      // scene elements; only the text element itself carries `.text`,
      // so a single pass here already visits each label exactly once
      // - no separate "walk containers" step needed, and therefore no
      // duplication to guard against beyond simple identical-line
      // dedup (e.g. two different decision branches both defaulting to
      // the same "Yes" label should still only contribute one line).
      if (!seenBodyText.has(text)) {
        seenBodyText.add(text);
        bodyLines.push(text);
      }
      continue;
    }

    if (type === "frame" || type === "magicframe") {
      const name = typeof raw.name === "string" ? raw.name.trim() : "";
      if (name.length > 0) metadataLines.push(name);
    }
  }

  return {
    body: bodyLines.join("\n"),
    metadataText: metadataLines.join("\n"),
  };
}

/**
 * Parses a whiteboard's stored `scene_json` and extracts search text
 * in one step - the shape every caller (indexing, rebuild,
 * reconciliation) actually has (a raw JSON string), never assuming
 * the caller has already parsed it. Returns `{ body: "", metadataText:
 * "" }` for invalid JSON rather than throwing - the same "invalid
 * content never crashes indexing" contract `extractWhiteboardSearchText`
 * itself already provides.
 */
export function extractWhiteboardSearchTextFromSceneJson(sceneJson: string): WhiteboardExtractedText {
  try {
    const parsed: unknown = JSON.parse(sceneJson);
    if (!parsed || typeof parsed !== "object") return EMPTY;
    const elements = (parsed as { elements?: unknown }).elements;
    return extractWhiteboardSearchText(elements);
  } catch {
    return EMPTY;
  }
}
