/**
 * Phase 7: the reusable whiteboard component library — real, editable
 * Excalidraw element groups (built on the same `templateComponents.ts`
 * framework every built-in template uses), inserted directly onto the
 * live canvas. See docs/WHITEBOARD_COMPONENTS.md.
 *
 * **No flattened images**: every component returns real
 * shape/text/badge elements — the same bound-text, tagged-metadata
 * construction the template redesign established — so an inserted
 * component is immediately editable and participates in customization
 * and layout tools exactly like a template-authored element.
 *
 * **Instance IDs, not fixed IDs**: unlike a template (built once per
 * whiteboard), a component can be inserted many times into the same
 * scene, so every builder takes a caller-supplied `idPrefix` (a fresh
 * `crypto.randomUUID()` per insertion — see `insertComponent()`) and
 * derives every element id from it, guaranteeing no collision with
 * anything already on the board.
 */

import type { ColorFamilyName } from "./designTokens";
import {
  createBadge,
  createCard,
  createDecisionNode,
  createPersonaCard,
  createProcessStep,
  type TemplateElementInput,
} from "./templateComponents";

export type ComponentCategory = "planning" | "meetings" | "product" | "software" | "diagram" | "education";

export const COMPONENT_CATEGORIES: readonly { key: ComponentCategory; label: string }[] = [
  { key: "planning", label: "Planning" },
  { key: "meetings", label: "Meetings" },
  { key: "product", label: "Product" },
  { key: "software", label: "Software" },
  { key: "diagram", label: "Diagram" },
  { key: "education", label: "Education" },
];

export type ComponentComplexity = "simple" | "standard";

export interface WhiteboardComponentDefinition {
  id: string;
  name: string;
  description: string;
  category: ComponentCategory;
  keywords: readonly string[];
  complexity: ComponentComplexity;
  defaultWidth: number;
  defaultHeight: number;
  supportsConnectorBinding: boolean;
  styleRole: "shape" | "shape-with-badge" | "composite";
  build: (idPrefix: string, x: number, y: number) => TemplateElementInput[];
}

function card(
  idPrefix: string,
  x: number,
  y: number,
  width: number,
  height: number,
  title: string,
  body: string | undefined,
  colorFamily: ColorFamilyName,
  shapeType?: "rectangle" | "ellipse" | "diamond",
): TemplateElementInput[] {
  return createCard({ id: idPrefix, x, y, width, height, title, body, colorFamily, shapeType });
}

export const WHITEBOARD_COMPONENTS: readonly WhiteboardComponentDefinition[] = [
  // ---- Planning ----
  {
    id: "task-card",
    name: "Task card",
    description: "A single actionable task with a short description.",
    category: "planning",
    keywords: ["task", "todo", "card", "planning"],
    complexity: "standard",
    defaultWidth: 220,
    defaultHeight: 110,
    supportsConnectorBinding: true,
    styleRole: "shape",
    build: (id, x, y) => card(id, x, y, 220, 110, "Task", "What needs to get done", "blue"),
  },
  {
    id: "milestone",
    name: "Milestone",
    description: "A key date or achievement marker.",
    category: "planning",
    keywords: ["milestone", "date", "marker", "planning"],
    complexity: "simple",
    defaultWidth: 160,
    defaultHeight: 90,
    supportsConnectorBinding: true,
    styleRole: "shape",
    build: (id, x, y) => card(id, x, y, 160, 90, "Milestone", undefined, "purple", "diamond"),
  },
  {
    id: "priority-badge",
    name: "Priority badge",
    description: "A small pill indicating priority level.",
    category: "planning",
    keywords: ["priority", "badge", "label", "planning"],
    complexity: "simple",
    defaultWidth: 90,
    defaultHeight: 26,
    supportsConnectorBinding: false,
    styleRole: "shape",
    build: (id, x, y) => createBadge(id, x, y, "High priority", "red"),
  },

  // ---- Meetings ----
  {
    id: "agenda-item",
    name: "Agenda item",
    description: "A single agenda entry with a short note.",
    category: "meetings",
    keywords: ["agenda", "meeting", "item"],
    complexity: "standard",
    defaultWidth: 240,
    defaultHeight: 100,
    supportsConnectorBinding: true,
    styleRole: "shape",
    build: (id, x, y) => card(id, x, y, 240, 100, "Agenda item", "What we'll cover", "blue"),
  },
  {
    id: "decision-card",
    name: "Decision card",
    description: "Records a decision made during a meeting.",
    category: "meetings",
    keywords: ["decision", "meeting", "outcome"],
    complexity: "standard",
    defaultWidth: 240,
    defaultHeight: 110,
    supportsConnectorBinding: true,
    styleRole: "shape",
    build: (id, x, y) => card(id, x, y, 240, 110, "Decision", "What was decided", "green"),
  },
  {
    id: "action-item",
    name: "Action item",
    description: "A follow-up action with an owner.",
    category: "meetings",
    keywords: ["action", "follow-up", "owner", "meeting"],
    complexity: "standard",
    defaultWidth: 240,
    defaultHeight: 110,
    supportsConnectorBinding: true,
    styleRole: "shape",
    build: (id, x, y) => card(id, x, y, 240, 110, "Action item", "Owner and due date", "orange"),
  },

  // ---- Product ----
  {
    id: "feature-card",
    name: "Feature card",
    description: "A single product feature with a short description.",
    category: "product",
    keywords: ["feature", "product", "card"],
    complexity: "standard",
    defaultWidth: 240,
    defaultHeight: 110,
    supportsConnectorBinding: true,
    styleRole: "shape",
    build: (id, x, y) => card(id, x, y, 240, 110, "Feature", "What it does for users", "blue"),
  },
  {
    id: "user-story",
    name: "User story",
    description: "An As a / I want / So that user story.",
    category: "product",
    keywords: ["user story", "story", "product", "agile"],
    complexity: "standard",
    defaultWidth: 260,
    defaultHeight: 130,
    supportsConnectorBinding: true,
    styleRole: "shape",
    build: (id, x, y) =>
      card(id, x, y, 260, 130, "User story", "As a ... I want ... so that ...", "teal"),
  },
  {
    id: "persona-card",
    name: "Persona card",
    description: "A user persona with a name and role.",
    category: "product",
    keywords: ["persona", "user", "product"],
    complexity: "standard",
    defaultWidth: 160,
    defaultHeight: 200,
    supportsConnectorBinding: false,
    styleRole: "composite",
    build: (id, x, y) => createPersonaCard({ id, x, y, name: "Persona name", role: "Role / segment", colorFamily: "purple" }),
  },

  // ---- Software ----
  {
    id: "client-node",
    name: "Client node",
    description: "A client / frontend application node.",
    category: "software",
    keywords: ["client", "frontend", "software", "architecture"],
    complexity: "simple",
    defaultWidth: 180,
    defaultHeight: 80,
    supportsConnectorBinding: true,
    styleRole: "shape",
    build: (id, x, y) => card(id, x, y, 180, 80, "Client", undefined, "blue"),
  },
  {
    id: "api-node",
    name: "API node",
    description: "A backend API / service boundary node.",
    category: "software",
    keywords: ["api", "service", "backend", "software", "architecture"],
    complexity: "simple",
    defaultWidth: 180,
    defaultHeight: 80,
    supportsConnectorBinding: true,
    styleRole: "shape",
    build: (id, x, y) => card(id, x, y, 180, 80, "API", undefined, "teal"),
  },
  {
    id: "database-node",
    name: "Database node",
    description: "A database / persistent storage node.",
    category: "software",
    keywords: ["database", "storage", "software", "architecture"],
    complexity: "simple",
    defaultWidth: 180,
    defaultHeight: 80,
    supportsConnectorBinding: true,
    styleRole: "shape",
    build: (id, x, y) => card(id, x, y, 180, 80, "Database", undefined, "orange"),
  },

  // ---- Diagram ----
  {
    id: "process-node",
    name: "Process node",
    description: "A numbered process step for flowcharts and roadmaps.",
    category: "diagram",
    keywords: ["process", "step", "flow", "diagram"],
    complexity: "standard",
    defaultWidth: 200,
    defaultHeight: 80,
    supportsConnectorBinding: true,
    styleRole: "shape-with-badge",
    build: (id, x, y) => createProcessStep({ id, x, y, width: 200, height: 80, stepNumber: 1, title: "Process step", colorFamily: "blue" }),
  },
  {
    id: "decision-node",
    name: "Decision node",
    description: "A yes/no decision diamond for flowcharts.",
    category: "diagram",
    keywords: ["decision", "diamond", "flow", "diagram"],
    complexity: "simple",
    defaultWidth: 220,
    defaultHeight: 110,
    supportsConnectorBinding: true,
    styleRole: "shape",
    build: (id, x, y) => createDecisionNode(id, x, y, 220, 110, "Decision?", "yellow"),
  },
  {
    id: "start-end-node",
    name: "Start / end node",
    description: "An oval marking the start or end of a flow.",
    category: "diagram",
    keywords: ["start", "end", "oval", "flow", "diagram"],
    complexity: "simple",
    defaultWidth: 180,
    defaultHeight: 70,
    supportsConnectorBinding: true,
    styleRole: "shape",
    build: (id, x, y) => card(id, x, y, 180, 70, "Start", undefined, "green", "ellipse"),
  },

  // ---- Education ----
  {
    id: "topic-card",
    name: "Topic card",
    description: "A study topic with a short note.",
    category: "education",
    keywords: ["topic", "study", "education"],
    complexity: "standard",
    defaultWidth: 220,
    defaultHeight: 100,
    supportsConnectorBinding: true,
    styleRole: "shape",
    build: (id, x, y) => card(id, x, y, 220, 100, "Topic", "What to study", "blue"),
  },
  {
    id: "study-task",
    name: "Study task",
    description: "A single study task with a target date.",
    category: "education",
    keywords: ["study", "task", "education"],
    complexity: "standard",
    defaultWidth: 220,
    defaultHeight: 100,
    supportsConnectorBinding: true,
    styleRole: "shape",
    build: (id, x, y) => card(id, x, y, 220, 100, "Study task", "Target date", "teal"),
  },
  {
    id: "flashcard",
    name: "Flashcard",
    description: "A simple front/back flashcard prompt.",
    category: "education",
    keywords: ["flashcard", "revision", "education"],
    complexity: "standard",
    defaultWidth: 220,
    defaultHeight: 130,
    supportsConnectorBinding: false,
    styleRole: "shape",
    build: (id, x, y) => card(id, x, y, 220, 130, "Flashcard", "Front prompt / back answer", "yellow"),
  },
];

const ids = new Set<string>();
for (const component of WHITEBOARD_COMPONENTS) {
  if (ids.has(component.id)) {
    throw new Error(`Duplicate whiteboard component id: ${component.id}`);
  }
  ids.add(component.id);
}

export function getComponentById(id: string): WhiteboardComponentDefinition | undefined {
  return WHITEBOARD_COMPONENTS.find((c) => c.id === id);
}

const INSERT_OFFSET_STEP = 24;
const INSERT_OFFSET_CYCLE = 8;

/**
 * Where a component lands when inserted: centered on the given
 * viewport-center scene coordinates, with a small predictable diagonal
 * offset per successive insertion (so repeatedly inserting the same
 * component doesn't stack every copy exactly on top of the last one)
 * that cycles back to zero after `INSERT_OFFSET_CYCLE` inserts rather
 * than drifting indefinitely off-screen.
 */
export function computeComponentInsertPosition(
  defaultWidth: number,
  defaultHeight: number,
  viewportCenterX: number,
  viewportCenterY: number,
  insertionIndex: number,
): { x: number; y: number } {
  const offset = (insertionIndex % INSERT_OFFSET_CYCLE) * INSERT_OFFSET_STEP;
  return {
    x: viewportCenterX - defaultWidth / 2 + offset,
    y: viewportCenterY - defaultHeight / 2 + offset,
  };
}

export function searchComponents(query: string, category: ComponentCategory | "all"): WhiteboardComponentDefinition[] {
  const q = query.trim().toLowerCase();
  return WHITEBOARD_COMPONENTS.filter((c) => {
    if (category !== "all" && c.category !== category) return false;
    if (!q) return true;
    return (
      c.name.toLowerCase().includes(q) ||
      c.description.toLowerCase().includes(q) ||
      c.keywords.some((k) => k.toLowerCase().includes(q))
    );
  });
}
