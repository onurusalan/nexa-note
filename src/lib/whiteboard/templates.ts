/**
 * Built-in whiteboard starter templates. Deliberately a small, curated
 * set (5, not the 20+ a rushed "template gallery" implies) — each one a
 * real, usable starting layout, not just a title on an empty canvas.
 * See docs/WHITEBOARD_ARCHITECTURE.md "Templates".
 *
 * Picking a template creates a brand-new ordinary whiteboard
 * (`is_template = 0`) whose initial `scene_json` is one of these — the
 * template itself is static code, never a database row. This keeps
 * `whiteboards.is_template`/`template_category` reserved for a possible
 * future "save my whiteboard as a reusable template" feature (out of
 * scope this session — see "Known Gaps") without conflating the two.
 *
 * Deliberately has no dependency on `@excalidraw/excalidraw` at all:
 * Excalidraw's own `restore()` (called internally whenever a scene is
 * loaded — see `WhiteboardEditorView.tsx`'s `parseInitialData`) fills in
 * every element property not specified here (`id`, `seed`, `strokeColor`,
 * `roundness`, etc. all get sane defaults), so a template only needs to
 * specify the properties that actually matter: type, position, size,
 * text, and color. This keeps the picker (`TemplatePickerDialog.tsx`,
 * used from the eagerly-loaded `WhiteboardsHomeView.tsx`) free to import
 * this module statically without pulling in Excalidraw's runtime.
 */

interface TemplateElementInput {
  type: "rectangle" | "ellipse" | "diamond" | "text" | "arrow";
  id: string;
  x: number;
  y: number;
  width?: number;
  height?: number;
  text?: string;
  fontSize?: number;
  strokeColor?: string;
  backgroundColor?: string;
  points?: readonly (readonly [number, number])[];
  textAlign?: "left" | "center" | "right";
}

function rect(
  id: string,
  x: number,
  y: number,
  width: number,
  height: number,
  backgroundColor: string,
  strokeColor = "#1e1e1e",
): TemplateElementInput {
  return { type: "rectangle", id, x, y, width, height, backgroundColor, strokeColor };
}

function ellipse(
  id: string,
  x: number,
  y: number,
  width: number,
  height: number,
  backgroundColor: string,
): TemplateElementInput {
  return { type: "ellipse", id, x, y, width, height, backgroundColor, strokeColor: "#1e1e1e" };
}

function diamond(id: string, x: number, y: number, width: number, height: number): TemplateElementInput {
  return { type: "diamond", id, x, y, width, height, backgroundColor: "#ffec99", strokeColor: "#1e1e1e" };
}

function label(
  id: string,
  x: number,
  y: number,
  text: string,
  fontSize = 20,
  textAlign: "left" | "center" | "right" = "left",
): TemplateElementInput {
  return { type: "text", id, x, y, text, fontSize, strokeColor: "#1e1e1e", textAlign };
}

function arrow(id: string, from: readonly [number, number], to: readonly [number, number]): TemplateElementInput {
  const [x, y] = from;
  return {
    type: "arrow",
    id,
    x,
    y,
    points: [[0, 0], [to[0] - x, to[1] - y]],
    strokeColor: "#1e1e1e",
  };
}

function buildSceneJson(elements: TemplateElementInput[]): string {
  return JSON.stringify({
    type: "excalidraw",
    version: 2,
    elements,
    appState: {},
    files: {},
  });
}

export interface WhiteboardTemplate {
  id: string;
  title: string;
  description: string;
  sceneJson: string;
}

/**
 * Shared category vocabulary for both built-in and user-saved templates
 * (`whiteboards.template_category`, migration 0007) — a free-text
 * column, but the UI only ever offers this fixed list plus "Other" so
 * the template manager's category filter stays meaningful instead of
 * accumulating one-off strings.
 */
export const TEMPLATE_CATEGORIES = [
  "Planning",
  "Business",
  "Software",
  "Education",
  "Meetings",
  "Brainstorming",
  "Other",
] as const;
export type TemplateCategory = (typeof TEMPLATE_CATEGORIES)[number];

function kanbanBoard(): WhiteboardTemplate {
  const columns = [
    { title: "To Do", x: 60, color: "#ffc9c9" },
    { title: "In Progress", x: 400, color: "#ffec99" },
    { title: "Done", x: 740, color: "#b2f2bb" },
  ];
  const elements: TemplateElementInput[] = [label("kanban-title", 60, 20, "Kanban Board", 28)];
  columns.forEach((col, i) => {
    elements.push(rect(`kanban-col-${i}`, col.x, 100, 300, 480, col.color));
    elements.push(label(`kanban-col-title-${i}`, col.x + 16, 116, col.title, 20));
    elements.push(rect(`kanban-card-${i}-a`, col.x + 16, 160, 268, 70, "#ffffff"));
  });
  return {
    id: "kanban-board",
    title: "Kanban Board",
    description: "To Do / In Progress / Done columns with starter cards.",
    sceneJson: buildSceneJson(elements),
  };
}

function swotAnalysis(): WhiteboardTemplate {
  const quadrants = [
    { title: "Strengths", x: 60, y: 100, color: "#b2f2bb" },
    { title: "Weaknesses", x: 460, y: 100, color: "#ffc9c9" },
    { title: "Opportunities", x: 60, y: 420, color: "#a5d8ff" },
    { title: "Threats", x: 460, y: 420, color: "#ffec99" },
  ];
  const elements: TemplateElementInput[] = [label("swot-title", 60, 20, "SWOT Analysis", 28)];
  quadrants.forEach((q, i) => {
    elements.push(rect(`swot-quad-${i}`, q.x, q.y, 380, 300, q.color));
    elements.push(label(`swot-quad-title-${i}`, q.x + 16, q.y + 16, q.title, 22));
  });
  return {
    id: "swot-analysis",
    title: "SWOT Analysis",
    description: "Strengths, Weaknesses, Opportunities, Threats quadrants.",
    sceneJson: buildSceneJson(elements),
  };
}

function retroBoard(): WhiteboardTemplate {
  const columns = [
    { title: "Went Well", x: 60, color: "#b2f2bb" },
    { title: "To Improve", x: 400, color: "#ffc9c9" },
    { title: "Action Items", x: 740, color: "#a5d8ff" },
  ];
  const elements: TemplateElementInput[] = [label("retro-title", 60, 20, "Retrospective", 28)];
  columns.forEach((col, i) => {
    elements.push(rect(`retro-col-${i}`, col.x, 100, 300, 480, col.color));
    elements.push(label(`retro-col-title-${i}`, col.x + 16, 116, col.title, 20));
    elements.push(rect(`retro-note-${i}`, col.x + 16, 160, 268, 60, "#ffffff"));
  });
  return {
    id: "retro-board",
    title: "Retrospective",
    description: "Went Well / To Improve / Action Items columns.",
    sceneJson: buildSceneJson(elements),
  };
}

function mindMap(): WhiteboardTemplate {
  const center: [number, number] = [460, 300];
  const branchOffsets: [number, number][] = [
    [-360, -160],
    [200, -220],
    [-360, 160],
    [200, 180],
  ];
  const elements: TemplateElementInput[] = [
    label("mindmap-title", 60, 20, "Mind Map", 28),
    ellipse("mindmap-center", center[0], center[1], 220, 100, "#ffec99"),
    label("mindmap-center-label", center[0] + 40, center[1] + 36, "Main Idea", 20, "center"),
  ];
  branchOffsets.forEach((offset, i) => {
    const bx = center[0] + offset[0];
    const by = center[1] + offset[1];
    elements.push(rect(`mindmap-branch-${i}`, bx, by, 180, 70, "#a5d8ff"));
    elements.push(label(`mindmap-branch-label-${i}`, bx + 16, by + 22, `Idea ${i + 1}`, 18));
    elements.push(
      arrow(
        `mindmap-arrow-${i}`,
        [center[0] + 110, center[1] + 50],
        [bx + 90, by + 35],
      ),
    );
  });
  return {
    id: "mind-map",
    title: "Mind Map",
    description: "A central topic with four connected branch ideas.",
    sceneJson: buildSceneJson(elements),
  };
}

function flowchartStarter(): WhiteboardTemplate {
  const elements: TemplateElementInput[] = [
    label("flow-title", 60, 20, "Flowchart", 28),
    ellipse("flow-start", 400, 100, 200, 80, "#b2f2bb"),
    label("flow-start-label", 460, 128, "Start", 20, "center"),
    rect("flow-process", 380, 240, 240, 80, "#a5d8ff"),
    label("flow-process-label", 420, 268, "Do the work", 20, "center"),
    diamond("flow-decision", 370, 380, 260, 120),
    label("flow-decision-label", 430, 428, "Ready?", 20, "center"),
    ellipse("flow-end", 400, 560, 200, 80, "#ffc9c9"),
    label("flow-end-label", 470, 588, "End", 20, "center"),
    arrow("flow-arrow-1", [500, 180], [500, 240]),
    arrow("flow-arrow-2", [500, 320], [500, 380]),
    arrow("flow-arrow-3", [500, 500], [500, 560]),
  ];
  return {
    id: "flowchart-starter",
    title: "Flowchart Starter",
    description: "Start → Process → Decision → End, already connected.",
    sceneJson: buildSceneJson(elements),
  };
}

export const WHITEBOARD_TEMPLATES: readonly WhiteboardTemplate[] = [
  kanbanBoard(),
  swotAnalysis(),
  retroBoard(),
  mindMap(),
  flowchartStarter(),
];
