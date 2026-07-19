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

export interface WhiteboardTemplate {
  id: string;
  title: string;
  description: string;
  category: TemplateCategory;
  sceneJson: string;
}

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
    category: "Planning",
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
    category: "Business",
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
    category: "Meetings",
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
    category: "Brainstorming",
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
    category: "Software",
    sceneJson: buildSceneJson(elements),
  };
}

function projectRoadmap(): WhiteboardTemplate {
  const quarters = [
    { title: "Q1", x: 60, color: "#a5d8ff" },
    { title: "Q2", x: 320, color: "#b2f2bb" },
    { title: "Q3", x: 580, color: "#ffec99" },
    { title: "Q4", x: 840, color: "#ffc9c9" },
  ];
  const elements: TemplateElementInput[] = [label("roadmap-title", 60, 20, "Project Roadmap", 28)];
  quarters.forEach((q, i) => {
    elements.push(rect(`roadmap-col-${i}`, q.x, 100, 240, 420, q.color));
    elements.push(label(`roadmap-col-title-${i}`, q.x + 16, 116, q.title, 22));
    elements.push(rect(`roadmap-milestone-${i}`, q.x + 16, 160, 208, 60, "#ffffff"));
  });
  return {
    id: "project-roadmap",
    title: "Project Roadmap",
    description: "Quarterly columns for milestones across the year.",
    category: "Planning",
    sceneJson: buildSceneJson(elements),
  };
}

function userJourney(): WhiteboardTemplate {
  const stages = [
    { title: "Awareness", x: 60 },
    { title: "Consideration", x: 320 },
    { title: "Purchase", x: 580 },
    { title: "Retention", x: 840 },
  ];
  const elements: TemplateElementInput[] = [label("journey-title", 60, 20, "User Journey", 28)];
  stages.forEach((stage, i) => {
    elements.push(rect(`journey-stage-${i}`, stage.x, 100, 220, 120, "#a5d8ff"));
    elements.push(label(`journey-stage-label-${i}`, stage.x + 16, 148, stage.title, 20, "center"));
    elements.push(rect(`journey-note-${i}`, stage.x, 260, 220, 160, "#ffffff"));
    if (i < stages.length - 1) {
      elements.push(arrow(`journey-arrow-${i}`, [stage.x + 220, 160], [stages[i + 1].x, 160]));
    }
  });
  return {
    id: "user-journey",
    title: "User Journey",
    description: "Awareness → Consideration → Purchase → Retention, with notes per stage.",
    category: "Business",
    sceneJson: buildSceneJson(elements),
  };
}

function businessModelCanvas(): WhiteboardTemplate {
  const blocks = [
    { title: "Key Partners", x: 60, y: 100, w: 260, h: 220, color: "#ffc9c9" },
    { title: "Key Activities", x: 340, y: 100, w: 260, h: 100, color: "#ffec99" },
    { title: "Value Propositions", x: 620, y: 100, w: 260, h: 220, color: "#b2f2bb" },
    { title: "Customer Relationships", x: 900, y: 100, w: 260, h: 100, color: "#a5d8ff" },
    { title: "Key Resources", x: 340, y: 220, w: 260, h: 100, color: "#ffec99" },
    { title: "Channels", x: 900, y: 220, w: 260, h: 100, color: "#a5d8ff" },
    { title: "Customer Segments", x: 1180, y: 100, w: 260, h: 220, color: "#d0bfff" },
    { title: "Cost Structure", x: 60, y: 340, w: 640, h: 100, color: "#ffc9c9" },
    { title: "Revenue Streams", x: 720, y: 340, w: 720, h: 100, color: "#b2f2bb" },
  ];
  const elements: TemplateElementInput[] = [label("bmc-title", 60, 20, "Business Model Canvas", 28)];
  blocks.forEach((b, i) => {
    elements.push(rect(`bmc-block-${i}`, b.x, b.y, b.w, b.h, b.color));
    elements.push(label(`bmc-block-title-${i}`, b.x + 12, b.y + 12, b.title, 16));
  });
  return {
    id: "business-model-canvas",
    title: "Business Model Canvas",
    description: "The classic 9-block canvas for mapping out a business model.",
    category: "Business",
    sceneJson: buildSceneJson(elements),
  };
}

function organizationChart(): WhiteboardTemplate {
  const top = { x: 460, y: 60 };
  const reports = [
    { title: "Engineering", x: 120 },
    { title: "Product", x: 460 },
    { title: "Operations", x: 800 },
  ];
  const elements: TemplateElementInput[] = [
    label("org-title", 60, 20, "Organization Chart", 28),
    rect("org-top", top.x, top.y, 220, 80, "#ffec99"),
    label("org-top-label", top.x + 30, top.y + 28, "Leadership", 18, "center"),
  ];
  reports.forEach((r, i) => {
    elements.push(rect(`org-report-${i}`, r.x, 240, 220, 80, "#a5d8ff"));
    elements.push(label(`org-report-label-${i}`, r.x + 30, 268, r.title, 18, "center"));
    elements.push(arrow(`org-arrow-${i}`, [top.x + 110, top.y + 80], [r.x + 110, 240]));
  });
  return {
    id: "organization-chart",
    title: "Organization Chart",
    description: "A leadership box branching into three team boxes.",
    category: "Business",
    sceneJson: buildSceneJson(elements),
  };
}

function decisionTree(): WhiteboardTemplate {
  const elements: TemplateElementInput[] = [
    label("dtree-title", 60, 20, "Decision Tree", 28),
    diamond("dtree-root", 380, 100, 260, 120),
    label("dtree-root-label", 430, 148, "Decision?", 20, "center"),
    rect("dtree-yes", 120, 320, 220, 100, "#b2f2bb"),
    label("dtree-yes-label", 160, 358, "Yes → Outcome A", 18, "center"),
    rect("dtree-no", 640, 320, 220, 100, "#ffc9c9"),
    label("dtree-no-label", 660, 358, "No → Outcome B", 18, "center"),
    arrow("dtree-arrow-yes", [440, 220], [230, 320]),
    arrow("dtree-arrow-no", [620, 220], [750, 320]),
  ];
  return {
    id: "decision-tree",
    title: "Decision Tree",
    description: "A single decision branching into Yes/No outcomes.",
    category: "Software",
    sceneJson: buildSceneJson(elements),
  };
}

function timeline(): WhiteboardTemplate {
  const milestones = [
    { title: "Kickoff", x: 100 },
    { title: "Milestone 1", x: 380 },
    { title: "Milestone 2", x: 660 },
    { title: "Launch", x: 940 },
  ];
  const elements: TemplateElementInput[] = [
    label("timeline-title", 60, 20, "Timeline", 28),
    arrow("timeline-line", [80, 200], [1180, 200]),
  ];
  milestones.forEach((m, i) => {
    elements.push(ellipse(`timeline-dot-${i}`, m.x, 180, 40, 40, "#a5d8ff"));
    elements.push(label(`timeline-label-${i}`, m.x - 20, 240, m.title, 18, "center"));
  });
  return {
    id: "timeline",
    title: "Timeline",
    description: "A horizontal line with four labeled milestones.",
    category: "Planning",
    sceneJson: buildSceneJson(elements),
  };
}

function weeklyPlanning(): WhiteboardTemplate {
  const days = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  const elements: TemplateElementInput[] = [label("week-title", 60, 20, "Weekly Planning", 28)];
  days.forEach((day, i) => {
    const x = 60 + i * 170;
    elements.push(rect(`week-col-${i}`, x, 100, 150, 420, "#eef2ff"));
    elements.push(label(`week-col-title-${i}`, x + 12, 116, day, 18));
  });
  return {
    id: "weekly-planning",
    title: "Weekly Planning",
    description: "Seven columns, one per day of the week.",
    category: "Planning",
    sceneJson: buildSceneJson(elements),
  };
}

function goalPlanning(): WhiteboardTemplate {
  const subGoals = [
    { title: "Sub-goal 1", x: 100 },
    { title: "Sub-goal 2", x: 460 },
    { title: "Sub-goal 3", x: 820 },
  ];
  const elements: TemplateElementInput[] = [
    label("goal-title", 60, 20, "Goal Planning", 28),
    ellipse("goal-main", 420, 100, 260, 100, "#ffec99"),
    label("goal-main-label", 460, 138, "Main Goal", 22, "center"),
  ];
  subGoals.forEach((g, i) => {
    elements.push(rect(`goal-sub-${i}`, g.x, 300, 240, 100, "#a5d8ff"));
    elements.push(label(`goal-sub-label-${i}`, g.x + 20, 338, g.title, 18, "center"));
    elements.push(arrow(`goal-arrow-${i}`, [550, 200], [g.x + 120, 300]));
  });
  return {
    id: "goal-planning",
    title: "Goal Planning",
    description: "A main goal broken down into three sub-goals.",
    category: "Planning",
    sceneJson: buildSceneJson(elements),
  };
}

function studyPlan(): WhiteboardTemplate {
  const subjects = [
    { title: "Subject 1", color: "#a5d8ff" },
    { title: "Subject 2", color: "#b2f2bb" },
    { title: "Subject 3", color: "#ffec99" },
    { title: "Subject 4", color: "#ffc9c9" },
  ];
  const elements: TemplateElementInput[] = [label("study-title", 60, 20, "Study Plan", 28)];
  subjects.forEach((s, i) => {
    const y = 100 + i * 110;
    elements.push(rect(`study-row-${i}`, 60, y, 900, 90, s.color));
    elements.push(label(`study-row-label-${i}`, 76, y + 16, s.title, 18));
  });
  return {
    id: "study-plan",
    title: "Study Plan",
    description: "A stacked list of subjects to schedule study time for.",
    category: "Education",
    sceneJson: buildSceneJson(elements),
  };
}

function productPlanning(): WhiteboardTemplate {
  const columns = [
    { title: "Now", x: 60, color: "#b2f2bb" },
    { title: "Next", x: 400, color: "#ffec99" },
    { title: "Later", x: 740, color: "#a5d8ff" },
  ];
  const elements: TemplateElementInput[] = [label("product-title", 60, 20, "Product Planning", 28)];
  columns.forEach((col, i) => {
    elements.push(rect(`product-col-${i}`, col.x, 100, 300, 480, col.color));
    elements.push(label(`product-col-title-${i}`, col.x + 16, 116, col.title, 20));
    elements.push(rect(`product-card-${i}`, col.x + 16, 160, 268, 70, "#ffffff"));
  });
  return {
    id: "product-planning",
    title: "Product Planning",
    description: "Now / Next / Later columns for prioritizing product work.",
    category: "Software",
    sceneJson: buildSceneJson(elements),
  };
}

function meetingAgenda(): WhiteboardTemplate {
  const items = ["Welcome & goals", "Updates", "Discussion", "Decisions", "Next steps"];
  const elements: TemplateElementInput[] = [label("agenda-title", 60, 20, "Meeting Agenda", 28)];
  items.forEach((item, i) => {
    const y = 100 + i * 90;
    elements.push(rect(`agenda-item-${i}`, 60, y, 700, 70, "#eef2ff"));
    elements.push(label(`agenda-item-label-${i}`, 80, y + 22, `${i + 1}. ${item}`, 18));
  });
  return {
    id: "meeting-agenda",
    title: "Meeting Agenda",
    description: "A numbered list of agenda items for a real meeting.",
    category: "Meetings",
    sceneJson: buildSceneJson(elements),
  };
}

function softwareArchitecture(): WhiteboardTemplate {
  const tiers = [
    { title: "Client", y: 100, color: "#a5d8ff" },
    { title: "Server / API", y: 260, color: "#ffec99" },
    { title: "Database", y: 420, color: "#b2f2bb" },
  ];
  const elements: TemplateElementInput[] = [label("arch-title", 60, 20, "Software Architecture", 28)];
  tiers.forEach((tier, i) => {
    elements.push(rect(`arch-tier-${i}`, 300, tier.y, 400, 120, tier.color));
    elements.push(label(`arch-tier-label-${i}`, 460, tier.y + 48, tier.title, 20, "center"));
    if (i < tiers.length - 1) {
      elements.push(arrow(`arch-arrow-${i}`, [500, tier.y + 120], [500, tiers[i + 1].y]));
    }
  });
  return {
    id: "software-architecture",
    title: "Software Architecture",
    description: "A three-tier client/server/database layout, already connected.",
    category: "Software",
    sceneJson: buildSceneJson(elements),
  };
}

function prosAndCons(): WhiteboardTemplate {
  const elements: TemplateElementInput[] = [
    label("proscons-title", 60, 20, "Pros and Cons", 28),
    rect("proscons-pros", 60, 100, 420, 480, "#b2f2bb"),
    label("proscons-pros-title", 76, 116, "Pros", 22),
    rect("proscons-cons", 520, 100, 420, 480, "#ffc9c9"),
    label("proscons-cons-title", 536, 116, "Cons", 22),
  ];
  return {
    id: "pros-and-cons",
    title: "Pros and Cons",
    description: "Two columns for weighing a decision.",
    category: "Brainstorming",
    sceneJson: buildSceneJson(elements),
  };
}

function eisenhowerMatrix(): WhiteboardTemplate {
  const quadrants = [
    { title: "Urgent & Important — Do", x: 60, y: 100, color: "#ffc9c9" },
    { title: "Not Urgent & Important — Schedule", x: 460, y: 100, color: "#a5d8ff" },
    { title: "Urgent & Not Important — Delegate", x: 60, y: 420, color: "#ffec99" },
    { title: "Not Urgent & Not Important — Delete", x: 460, y: 420, color: "#e9ecef" },
  ];
  const elements: TemplateElementInput[] = [label("eisenhower-title", 60, 20, "Eisenhower Matrix", 28)];
  quadrants.forEach((q, i) => {
    elements.push(rect(`eisenhower-quad-${i}`, q.x, q.y, 380, 300, q.color));
    elements.push(label(`eisenhower-quad-title-${i}`, q.x + 16, q.y + 16, q.title, 16));
  });
  return {
    id: "eisenhower-matrix",
    title: "Eisenhower Matrix",
    description: "Urgent/Important quadrants for prioritizing tasks.",
    category: "Planning",
    sceneJson: buildSceneJson(elements),
  };
}

function customerPersona(): WhiteboardTemplate {
  const traits = [
    { title: "Goals", x: 700, y: 100 },
    { title: "Frustrations", x: 700, y: 260 },
    { title: "Behaviors", x: 700, y: 420 },
    { title: "Preferred channels", x: 60, y: 420 },
  ];
  const elements: TemplateElementInput[] = [
    label("persona-title", 60, 20, "Customer Persona", 28),
    ellipse("persona-photo", 60, 100, 220, 220, "#e9ecef"),
    label("persona-name", 60, 340, "Name, age, role", 18, "center"),
  ];
  traits.forEach((t, i) => {
    elements.push(rect(`persona-trait-${i}`, t.x, t.y, 380, 140, "#a5d8ff"));
    elements.push(label(`persona-trait-label-${i}`, t.x + 16, t.y + 16, t.title, 18));
  });
  return {
    id: "customer-persona",
    title: "Customer Persona",
    description: "A photo placeholder plus goals/frustrations/behaviors/channels.",
    category: "Business",
    sceneJson: buildSceneJson(elements),
  };
}

export const WHITEBOARD_TEMPLATES: readonly WhiteboardTemplate[] = [
  kanbanBoard(),
  swotAnalysis(),
  retroBoard(),
  mindMap(),
  flowchartStarter(),
  projectRoadmap(),
  userJourney(),
  businessModelCanvas(),
  organizationChart(),
  decisionTree(),
  timeline(),
  weeklyPlanning(),
  goalPlanning(),
  studyPlan(),
  productPlanning(),
  meetingAgenda(),
  softwareArchitecture(),
  prosAndCons(),
  eisenhowerMatrix(),
  customerPersona(),
];
