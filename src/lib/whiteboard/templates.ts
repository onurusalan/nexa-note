/**
 * Built-in whiteboard starter templates — 20 curated layouts, each
 * built from `templateComponents.ts` (bound cards/sections/badges/
 * connectors) and `designTokens.ts` (typography/spacing/color), not
 * hand-placed raw shapes. Redesigned in full — real example content,
 * consistent visual hierarchy, semantic connector styling, and
 * balanced spacing — replacing the original placeholder-heavy
 * versions. See docs/WHITEBOARD_QUALITY_AUDIT.md for the specific
 * findings this redesign addresses, and
 * docs/WHITEBOARD_TEMPLATE_FRAMEWORK.md for the component library
 * itself.
 *
 * Picking a template creates a brand-new ordinary whiteboard
 * (`is_template = 0`), not a reference to some template row — see
 * docs/WHITEBOARD_ARCHITECTURE.md "Templates" for the full mechanism,
 * unchanged by this redesign. Every template id is stable across this
 * redesign (existing tests and any previously-created whiteboards
 * that happened to start from one are unaffected).
 */

import {
  bindConnector,
  createBadge,
  createCard,
  createColumn,
  createConnector,
  createDecisionNode,
  createFooterHint,
  createLegend,
  createPersonaCard,
  createProcessStep,
  createSectionHeader,
  createSticky,
  createSwimlane,
  createTimeline,
  createTitleBlock,
  type TemplateElementInput,
} from "./templateComponents";
import { COLOR_FAMILIES, SPACING, type ColorFamilyName } from "./designTokens";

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

const TITLE_X = 60;
const TITLE_Y = 20;
const CONTENT_Y = 140;

// ---------------------------------------------------------------------------
// 1. Kanban Board
// ---------------------------------------------------------------------------
function kanbanBoard(): WhiteboardTemplate {
  const columns: {
    title: string;
    family: ColorFamilyName;
    wip?: number;
    cards: { title: string; owner: string; due: string; badge?: string; badgeFamily?: ColorFamilyName }[];
  }[] = [
    { title: "Backlog", family: "gray", cards: [{ title: "Research competitor pricing", owner: "Team", due: "—" }] },
    {
      title: "To Do",
      family: "blue",
      wip: 3,
      cards: [{ title: "Design empty states", owner: "Maya", due: "Fri", badge: "High priority", badgeFamily: "red" }],
    },
    {
      title: "In Progress",
      family: "orange",
      wip: 2,
      cards: [{ title: "Build API endpoints", owner: "Sam", due: "Mon", badge: "In progress", badgeFamily: "orange" }],
    },
    {
      title: "Review",
      family: "purple",
      wip: 2,
      cards: [{ title: "Update onboarding copy", owner: "Priya", due: "Today", badge: "Needs review", badgeFamily: "purple" }],
    },
    { title: "Done", family: "green", cards: [{ title: "Set up CI pipeline", owner: "Alex", due: "Shipped", badge: "Done", badgeFamily: "green" }] },
  ];

  const columnWidth = 260;
  const columnHeight = 560;
  const elements: TemplateElementInput[] = [
    ...createTitleBlock("kanban", TITLE_X, TITLE_Y, "Kanban Board", "Track work from backlog to done — drag cards across columns as status changes."),
  ];

  columns.forEach((col, i) => {
    const x = TITLE_X + i * (columnWidth + SPACING.sectionGap);
    const { elements: colElements, contentArea } = createColumn({
      id: `kanban-col-${i}`,
      x,
      y: CONTENT_Y,
      width: columnWidth,
      height: columnHeight,
      title: col.title,
      colorFamily: col.family,
    });
    elements.push(...colElements);

    let cursorY = contentArea.y;
    if (col.wip) {
      elements.push(createFooterHint(`kanban-wip-${i}`, contentArea.x, cursorY, `WIP limit: ${col.wip}`));
      cursorY += 26;
    }
    col.cards.forEach((card, j) => {
      if (card.badge) {
        elements.push(...createBadge(`kanban-badge-${i}-${j}`, contentArea.x, cursorY, card.badge, card.badgeFamily ?? "gray"));
        cursorY += 34;
      }
      const cardHeight = 90;
      elements.push(
        ...createCard({
          id: `kanban-card-${i}-${j}`,
          x: contentArea.x,
          y: cursorY,
          width: contentArea.width,
          height: cardHeight,
          title: card.title,
          body: `Owner: ${card.owner} · Due: ${card.due}`,
          colorFamily: "neutral",
          preset: "secondaryCard",
        }),
      );
      cursorY += cardHeight + SPACING.cardGap;
    });
  });

  elements.push(
    createFooterHint(
      "kanban-footer",
      TITLE_X,
      CONTENT_Y + columnHeight + SPACING.groupGap,
      "Tip: add your own cards, drag between columns, and adjust WIP limits to fit your team.",
    ),
  );

  return {
    id: "kanban-board",
    title: "Kanban Board",
    description: "Backlog → To Do → In Progress → Review → Done, with sample cards, priority badges, owners, and WIP limits.",
    category: "Planning",
    sceneJson: buildSceneJson(elements),
  };
}

// ---------------------------------------------------------------------------
// 2. SWOT Analysis
// ---------------------------------------------------------------------------
function swotAnalysis(): WhiteboardTemplate {
  const size = 640;
  const half = (size - SPACING.cardGap) / 2;
  const quadrants: { title: string; prompt: string; family: ColorFamilyName; x: number; y: number }[] = [
    { title: "Strengths", prompt: "What do we do well? What advantages do we have?", family: "green", x: TITLE_X, y: CONTENT_Y },
    { title: "Weaknesses", prompt: "What could we improve? Where do we fall behind?", family: "red", x: TITLE_X + half + SPACING.cardGap, y: CONTENT_Y },
    { title: "Opportunities", prompt: "What trends or gaps could we take advantage of?", family: "blue", x: TITLE_X, y: CONTENT_Y + half + SPACING.cardGap },
    {
      title: "Threats",
      prompt: "What obstacles or competitors do we face?",
      family: "yellow",
      x: TITLE_X + half + SPACING.cardGap,
      y: CONTENT_Y + half + SPACING.cardGap,
    },
  ];
  const elements: TemplateElementInput[] = [
    ...createTitleBlock("swot", TITLE_X, TITLE_Y, "SWOT Analysis", "Strengths, Weaknesses, Opportunities, and Threats — one sticky per idea."),
  ];
  quadrants.forEach((q, i) => {
    elements.push(
      ...createCard({ id: `swot-quad-${i}`, x: q.x, y: q.y, width: half, height: half, title: q.title, body: q.prompt, colorFamily: q.family, preset: "matrixQuadrant" }),
    );
  });
  elements.push(createFooterHint("swot-footer", TITLE_X, CONTENT_Y + size + SPACING.groupGap, "Add sticky notes under each question as your team brainstorms."));
  return {
    id: "swot-analysis",
    title: "SWOT Analysis",
    description: "A balanced 2x2 matrix with prompt questions for Strengths, Weaknesses, Opportunities, and Threats.",
    category: "Business",
    sceneJson: buildSceneJson(elements),
  };
}

// ---------------------------------------------------------------------------
// 3. Retrospective
// ---------------------------------------------------------------------------
function retroBoard(): WhiteboardTemplate {
  const columnWidth = 260;
  const columnHeight = 480;
  const columns: { title: string; family: ColorFamilyName }[] = [
    { title: "Went Well", family: "green" },
    { title: "Could Improve", family: "red" },
    { title: "Action Items", family: "blue" },
    { title: "Shout-outs", family: "purple" },
  ];
  const elements: TemplateElementInput[] = [
    ...createTitleBlock("retro", TITLE_X, TITLE_Y, "Retrospective", "Reflect as a team — what went well, what to improve, and what we'll do next."),
  ];
  columns.forEach((col, i) => {
    const x = TITLE_X + i * (columnWidth + SPACING.sectionGap);
    const { elements: colEls, contentArea } = createColumn({ id: `retro-col-${i}`, x, y: CONTENT_Y, width: columnWidth, height: columnHeight, title: col.title, colorFamily: col.family });
    elements.push(...colEls);
    if (i === 0) {
      elements.push(...createSticky("retro-note-0", contentArea.x, contentArea.y, "Shipped the new onboarding flow", col.family));
    } else if (i === 1) {
      elements.push(...createSticky("retro-note-1", contentArea.x, contentArea.y, "Standups ran long this sprint", col.family));
    } else if (i === 2) {
      elements.push(
        ...createCard({
          id: "retro-action-0",
          x: contentArea.x,
          y: contentArea.y,
          width: contentArea.width,
          height: 90,
          title: "Timebox standups to 10 min",
          body: "Owner: Sam · Due: Next sprint",
          colorFamily: "neutral",
          preset: "secondaryCard",
        }),
      );
    } else {
      elements.push(...createSticky("retro-note-3", contentArea.x, contentArea.y, "Great debugging work from Priya!", col.family));
    }
  });
  elements.push(
    createFooterHint("retro-footer", TITLE_X, CONTENT_Y + columnHeight + SPACING.groupGap, "Add a sticky note per idea, then vote and turn the top ones into action items."),
  );
  return {
    id: "retro-board",
    title: "Retrospective",
    description: "Went Well / Could Improve / Action Items / Shout-outs, with example stickies and an owner + due date on each action.",
    category: "Meetings",
    sceneJson: buildSceneJson(elements),
  };
}

// ---------------------------------------------------------------------------
// 4. Mind Map
// ---------------------------------------------------------------------------
function mindMap(): WhiteboardTemplate {
  const center: [number, number] = [700, 420];
  const branches: { title: string; family: ColorFamilyName; dx: number; dy: number }[] = [
    { title: "Content Plan", family: "blue", dx: -420, dy: -180 },
    { title: "Marketing Channels", family: "green", dx: 300, dy: -220 },
    { title: "Budget & Tools", family: "orange", dx: -420, dy: 180 },
    { title: "Launch Timeline", family: "purple", dx: 300, dy: 200 },
  ];
  const elements: TemplateElementInput[] = [
    ...createTitleBlock("mindmap", TITLE_X, TITLE_Y, "Mind Map", "Start from one central idea and branch outward — duplicate a branch to keep expanding."),
    ...createCard({ id: "mindmap-center", x: center[0] - 110, y: center[1] - 50, width: 220, height: 100, title: "Campaign Launch", colorFamily: "yellow", preset: "primaryCard" }),
  ];

  branches.forEach((b, i) => {
    const bx = center[0] + b.dx;
    const by = center[1] + b.dy;
    elements.push(...createCard({ id: `mindmap-branch-${i}`, x: bx, y: by, width: 220, height: 90, title: b.title, colorFamily: b.family, preset: "primaryCard" }));
    const fromX = center[0] + (b.dx > 0 ? 110 : -110);
    const fromY = center[1];
    const toX = bx + (b.dx > 0 ? 0 : 220);
    const toY = by + 45;
    elements.push(...createConnector(`mindmap-arrow-${i}`, [fromX, fromY], [toX, toY], "secondaryArrow"));
    // Structural: each branch is a real child of the central topic —
    // moving either the center card or a branch card must keep the
    // connector attached. See docs/WHITEBOARD_CONNECTORS.md.
    bindConnector(elements, `mindmap-arrow-${i}`, "mindmap-center", `mindmap-branch-${i}`);
  });

  elements.push(createFooterHint("mindmap-footer", TITLE_X, center[1] + 320, "Tip: add a second ring of sub-branches for more detail."));
  return {
    id: "mind-map",
    title: "Mind Map",
    description: "A central topic with four connected branches, ready to expand with sub-branches.",
    category: "Brainstorming",
    sceneJson: buildSceneJson(elements),
  };
}

// ---------------------------------------------------------------------------
// 5. Flowchart
// ---------------------------------------------------------------------------
function flowchartStarter(): WhiteboardTemplate {
  const cx = 520;
  const elements: TemplateElementInput[] = [
    ...createTitleBlock("flow", TITLE_X, TITLE_Y, "Flowchart", "Map a process step by step — start, do the work, decide, and finish."),
  ];
  elements.push(...createCard({ id: "flow-start", x: cx - 100, y: CONTENT_Y, width: 200, height: 70, title: "Start", colorFamily: "green", preset: "startEndNode", shapeType: "ellipse" }));
  elements.push(
    ...createCard({ id: "flow-process", x: cx - 120, y: CONTENT_Y + 130, width: 240, height: 80, title: "Do the work", colorFamily: "blue", preset: "processNode" }),
  );
  elements.push(...createDecisionNode("flow-decision", cx - 130, CONTENT_Y + 280, 260, 120, "Ready to ship?", "yellow"));
  elements.push(
    ...createCard({ id: "flow-end", x: cx - 100, y: CONTENT_Y + 480, width: 200, height: 70, title: "End", colorFamily: "red", preset: "startEndNode", shapeType: "ellipse" }),
  );
  elements.push(
    ...createCard({
      id: "flow-rework",
      x: cx + 260,
      y: CONTENT_Y + 260,
      width: 200,
      height: 80,
      title: "Address feedback",
      colorFamily: "orange",
      preset: "processNode",
    }),
  );

  elements.push(...createConnector("flow-arrow-1", [cx, CONTENT_Y + 70], [cx, CONTENT_Y + 130], "primaryArrow"));
  elements.push(...createConnector("flow-arrow-2", [cx, CONTENT_Y + 210], [cx, CONTENT_Y + 280], "primaryArrow"));
  elements.push(...createConnector("flow-arrow-yes", [cx, CONTENT_Y + 400], [cx, CONTENT_Y + 480], "decisionBranch", "Yes"));
  elements.push(...createConnector("flow-arrow-no", [cx + 130, CONTENT_Y + 340], [cx + 260, CONTENT_Y + 300], "decisionBranch", "No"));
  elements.push(...createConnector("flow-arrow-loop", [cx + 260, CONTENT_Y + 300], [cx + 130, CONTENT_Y + 340], "dashedDependency"));
  // All five arrows are real structural flow edges — see
  // docs/WHITEBOARD_CONNECTORS.md's Flowchart row.
  bindConnector(elements, "flow-arrow-1", "flow-start", "flow-process");
  bindConnector(elements, "flow-arrow-2", "flow-process", "flow-decision");
  bindConnector(elements, "flow-arrow-yes", "flow-decision", "flow-end");
  bindConnector(elements, "flow-arrow-no", "flow-decision", "flow-rework");
  bindConnector(elements, "flow-arrow-loop", "flow-rework", "flow-decision");

  elements.push(
    ...createLegend("flow-legend", cx + 260, CONTENT_Y, [
      { colorFamily: "green", label: "Start / End (oval)" },
      { colorFamily: "blue", label: "Process step (rectangle)" },
      { colorFamily: "yellow", label: "Decision (diamond)" },
    ]),
  );

  return {
    id: "flowchart-starter",
    title: "Flowchart Starter",
    description: "Start → Process → Decision → End, already connected, with a Yes/No branch and a shape-meaning legend.",
    category: "Software",
    sceneJson: buildSceneJson(elements),
  };
}

// ---------------------------------------------------------------------------
// 6. Project Roadmap
// ---------------------------------------------------------------------------
function projectRoadmap(): WhiteboardTemplate {
  const columnWidth = 260;
  const columnHeight = 500;
  const quarters: { title: string; current?: boolean }[] = [{ title: "Q1" }, { title: "Q2", current: true }, { title: "Q3" }, { title: "Q4" }];
  const milestones: { quarter: number; title: string; workstream: string; status: "green" | "yellow" | "red" }[] = [
    { quarter: 0, title: "Discovery complete", workstream: "Engineering", status: "green" },
    { quarter: 1, title: "Beta launch", workstream: "Engineering", status: "yellow" },
    { quarter: 1, title: "Brand refresh", workstream: "Design", status: "green" },
    { quarter: 2, title: "GA release", workstream: "Engineering", status: "red" },
    { quarter: 3, title: "Expansion campaign", workstream: "Marketing", status: "green" },
  ];

  const elements: TemplateElementInput[] = [
    ...createTitleBlock("roadmap", TITLE_X, TITLE_Y, "Project Roadmap", "Milestones across the year, grouped by quarter and workstream."),
  ];

  const columnX: number[] = [];
  quarters.forEach((q, i) => {
    const x = TITLE_X + i * (columnWidth + SPACING.sectionGap);
    columnX.push(x);
    const { elements: colEls } = createColumn({ id: `roadmap-col-${i}`, x, y: CONTENT_Y, width: columnWidth, height: columnHeight, title: q.title, colorFamily: q.current ? "indigo" : "neutral" });
    elements.push(...colEls);
    if (q.current) {
      elements.push(...createBadge(`roadmap-current-${i}`, x + columnWidth - 76, CONTENT_Y + 6, "Now", "indigo"));
    }
  });

  const cardHeight = 80;
  const perQuarterCursor = new Map<number, number>();
  milestones.forEach((m, i) => {
    const cursorStart = CONTENT_Y + 68;
    const cursorY = cursorStart + (perQuarterCursor.get(m.quarter) ?? 0) * (cardHeight + SPACING.cardGap);
    perQuarterCursor.set(m.quarter, (perQuarterCursor.get(m.quarter) ?? 0) + 1);
    elements.push(
      ...createCard({
        id: `roadmap-milestone-${i}`,
        x: columnX[m.quarter] + SPACING.innerPadding,
        y: cursorY,
        width: columnWidth - 2 * SPACING.innerPadding,
        height: cardHeight,
        title: m.title,
        body: m.workstream,
        colorFamily: m.status,
        preset: "secondaryCard",
      }),
    );
  });

  elements.push(
    ...createLegend("roadmap-legend", TITLE_X, CONTENT_Y + columnHeight + SPACING.titleSpacing, [
      { colorFamily: "green", label: "On track" },
      { colorFamily: "yellow", label: "At risk" },
      { colorFamily: "red", label: "Blocked" },
    ]),
  );
  elements.push(
    createFooterHint(
      "roadmap-footer",
      TITLE_X,
      CONTENT_Y + columnHeight + SPACING.titleSpacing + 100,
      "Tip: connect two milestones with a dashed arrow to show a dependency between quarters.",
    ),
  );

  return {
    id: "project-roadmap",
    title: "Project Roadmap",
    description: "Quarterly columns for milestones across the year, with a status legend and a current-period marker.",
    category: "Planning",
    sceneJson: buildSceneJson(elements),
  };
}

// ---------------------------------------------------------------------------
// 7. User Journey
// ---------------------------------------------------------------------------
function userJourney(): WhiteboardTemplate {
  const stages = [
    { title: "Awareness", action: "Sees an ad", thought: "“Is this for me?”", emotionY: 40, pain: "Too much choice", opportunity: "Clear one-line value prop" },
    { title: "Consideration", action: "Reads reviews", thought: "“Does this actually work?”", emotionY: 10, pain: "Pricing unclear", opportunity: "Show pricing upfront" },
    { title: "Purchase", action: "Starts checkout", thought: "“This was easy!”", emotionY: -30, pain: "Extra signup steps", opportunity: "One-click checkout" },
    { title: "Retention", action: "Uses weekly", thought: "“Wish I knew this sooner.”", emotionY: -10, pain: "Feature discovery", opportunity: "In-app tips" },
  ];
  const columnWidth = 260;
  const elements: TemplateElementInput[] = [
    ...createTitleBlock("journey", TITLE_X, TITLE_Y, "User Journey", "Follow a user from first contact to loyal customer — actions, thoughts, and emotions at each stage."),
  ];

  const baselineY = CONTENT_Y + 40;
  const emotionPoints: [number, number][] = [];
  stages.forEach((stage, i) => {
    const x = TITLE_X + i * (columnWidth + SPACING.cardGap);
    elements.push(...createSectionHeader(`journey-header-${i}`, x, CONTENT_Y, columnWidth, stage.title, "blue"));
    emotionPoints.push([x + columnWidth / 2, baselineY + 90 - stage.emotionY]);
  });

  // Emotional curve: a single connected polyline through each stage's emotion point.
  const curveOrigin = emotionPoints[0];
  elements.push({
    type: "arrow",
    id: "journey-emotion-curve",
    x: curveOrigin[0],
    y: curveOrigin[1],
    points: emotionPoints.map(([px, py]) => [px - curveOrigin[0], py - curveOrigin[1]]),
    strokeColor: COLOR_FAMILIES.orange.accent,
    strokeStyle: "solid",
    strokeWidth: 2,
    endArrowhead: null,
  });
  elements.push(createFooterHint("journey-emotion-label", TITLE_X, CONTENT_Y + 54, "Emotional curve (higher = more positive)"));

  stages.forEach((stage, i) => {
    const x = TITLE_X + i * (columnWidth + SPACING.cardGap);
    let y = baselineY + 130;
    const rows: { label: string; value: string; family: ColorFamilyName }[] = [
      { label: "Action", value: stage.action, family: "neutral" },
      { label: "Thought", value: stage.thought, family: "indigo" },
      { label: "Pain point", value: stage.pain, family: "red" },
      { label: "Opportunity", value: stage.opportunity, family: "green" },
    ];
    rows.forEach((row, j) => {
      elements.push(
        ...createCard({
          id: `journey-row-${i}-${j}`,
          x,
          y,
          width: columnWidth,
          height: 70,
          title: row.label,
          body: row.value,
          colorFamily: row.family,
          preset: "secondaryCard",
        }),
      );
      y += 70 + SPACING.cardGap;
    });
    if (i < stages.length - 1) {
      elements.push(...createConnector(`journey-arrow-${i}`, [x + columnWidth, CONTENT_Y + 22], [x + columnWidth + SPACING.cardGap, CONTENT_Y + 22], "primaryArrow"));
      // Structural: sequential stage flow between column headers. The
      // separate `journey-emotion-curve` polyline is a decorative
      // annotation across multiple points, not a two-node edge, and is
      // deliberately never bound — see docs/WHITEBOARD_CONNECTORS.md.
      bindConnector(elements, `journey-arrow-${i}`, `journey-header-${i}`, `journey-header-${i + 1}`);
    }
  });

  return {
    id: "user-journey",
    title: "User Journey",
    description: "Awareness → Consideration → Purchase → Retention, with actions, thoughts, pain points, opportunities, and an emotional curve.",
    category: "Business",
    sceneJson: buildSceneJson(elements),
  };
}

// ---------------------------------------------------------------------------
// 8. Business Model Canvas
// ---------------------------------------------------------------------------
function businessModelCanvas(): WhiteboardTemplate {
  const blocks: { title: string; prompt: string; x: number; y: number; w: number; h: number; family: ColorFamilyName }[] = [
    { title: "Key Partners", prompt: "Who helps us deliver value?", x: TITLE_X, y: CONTENT_Y, w: 260, h: 220, family: "red" },
    { title: "Key Activities", prompt: "What must we do well?", x: TITLE_X + 280, y: CONTENT_Y, w: 260, h: 100, family: "yellow" },
    { title: "Value Propositions", prompt: "What problem do we solve?", x: TITLE_X + 560, y: CONTENT_Y, w: 260, h: 220, family: "green" },
    { title: "Customer Relationships", prompt: "How do we engage customers?", x: TITLE_X + 840, y: CONTENT_Y, w: 260, h: 100, family: "blue" },
    { title: "Key Resources", prompt: "What do we need to deliver this?", x: TITLE_X + 280, y: CONTENT_Y + 120, w: 260, h: 100, family: "yellow" },
    { title: "Channels", prompt: "How do customers reach us?", x: TITLE_X + 840, y: CONTENT_Y + 120, w: 260, h: 100, family: "blue" },
    { title: "Customer Segments", prompt: "Who are we creating value for?", x: TITLE_X + 1120, y: CONTENT_Y, w: 260, h: 220, family: "purple" },
    { title: "Cost Structure", prompt: "What are our biggest costs?", x: TITLE_X, y: CONTENT_Y + 240, w: 620, h: 110, family: "red" },
    { title: "Revenue Streams", prompt: "How do we make money?", x: TITLE_X + 640, y: CONTENT_Y + 240, w: 740, h: 110, family: "green" },
  ];
  const elements: TemplateElementInput[] = [
    ...createTitleBlock("bmc", TITLE_X, TITLE_Y, "Business Model Canvas", "The classic 9-block canvas for mapping out a business model."),
  ];
  blocks.forEach((b, i) => {
    elements.push(
      ...createCard({ id: `bmc-block-${i}`, x: b.x, y: b.y, width: b.w, height: b.h, title: b.title, body: b.prompt, colorFamily: b.family, preset: "matrixQuadrant" }),
    );
  });
  return {
    id: "business-model-canvas",
    title: "Business Model Canvas",
    description: "The classic 9-block canvas, with a guiding prompt question in every section.",
    category: "Business",
    sceneJson: buildSceneJson(elements),
  };
}

// ---------------------------------------------------------------------------
// 9. Organization Chart
// ---------------------------------------------------------------------------
function organizationChart(): WhiteboardTemplate {
  const top = { x: 520, y: CONTENT_Y };
  const reports = [
    { title: "Engineering", role: "VP Engineering", x: 140 },
    { title: "Product", role: "VP Product", x: 520 },
    { title: "Operations", role: "VP Operations", x: 900 },
  ];
  const elements: TemplateElementInput[] = [
    ...createTitleBlock("org", TITLE_X, TITLE_Y, "Organization Chart", "Leadership branching into teams — duplicate a card and connect it to add more reports."),
    ...createCard({ id: "org-top", x: top.x, y: top.y, width: 220, height: 90, title: "CEO", body: "Leadership", colorFamily: "indigo", preset: "primaryCard" }),
  ];
  reports.forEach((r, i) => {
    elements.push(
      ...createCard({ id: `org-report-${i}`, x: r.x, y: CONTENT_Y + 220, width: 220, height: 90, title: r.title, body: r.role, colorFamily: "blue", preset: "primaryCard" }),
    );
    elements.push(...createConnector(`org-arrow-${i}`, [top.x + 110, top.y + 90], [r.x + 110, CONTENT_Y + 220], "primaryArrow"));
    // Structural: a real reporting relationship — see
    // docs/WHITEBOARD_CONNECTORS.md's Organization Chart row.
    bindConnector(elements, `org-arrow-${i}`, "org-top", `org-report-${i}`);
  });
  return {
    id: "organization-chart",
    title: "Organization Chart",
    description: "A leadership box branching into three team boxes with role labels — an expandable pattern for more reports.",
    category: "Business",
    sceneJson: buildSceneJson(elements),
  };
}

// ---------------------------------------------------------------------------
// 10. Decision Tree
// ---------------------------------------------------------------------------
function decisionTree(): WhiteboardTemplate {
  const elements: TemplateElementInput[] = [
    ...createTitleBlock("dtree", TITLE_X, TITLE_Y, "Decision Tree", "A single decision, its criteria, and the outcomes on each branch."),
    ...createDecisionNode("dtree-root", 420, CONTENT_Y, 260, 120, "Launch this quarter?", "yellow"),
    createFooterHint("dtree-criteria", 420, CONTENT_Y + 130, "Criteria: engineering readiness, market timing, budget"),
    ...createCard({ id: "dtree-yes", x: 120, y: CONTENT_Y + 220, width: 260, height: 110, title: "Yes → Launch as planned", colorFamily: "green", preset: "secondaryCard" }),
    ...createBadge("dtree-yes-confidence", 120, CONTENT_Y + 340, "High confidence", "green"),
    ...createCard({ id: "dtree-no", x: 700, y: CONTENT_Y + 220, width: 260, height: 110, title: "No → Delay one sprint", colorFamily: "red", preset: "secondaryCard" }),
    ...createBadge("dtree-no-risk", 700, CONTENT_Y + 340, "Revenue risk", "red"),
    ...createConnector("dtree-arrow-yes", [480, CONTENT_Y + 190], [250, CONTENT_Y + 220], "decisionBranch", "Yes"),
    ...createConnector("dtree-arrow-no", [680, CONTENT_Y + 190], [830, CONTENT_Y + 220], "decisionBranch", "No"),
  ];
  // Structural: real decision branches — see
  // docs/WHITEBOARD_CONNECTORS.md's Decision Tree row.
  bindConnector(elements, "dtree-arrow-yes", "dtree-root", "dtree-yes");
  bindConnector(elements, "dtree-arrow-no", "dtree-root", "dtree-no");
  return {
    id: "decision-tree",
    title: "Decision Tree",
    description: "A single decision branching into Yes/No outcomes, with stated criteria and a confidence/risk marker on each branch.",
    category: "Software",
    sceneJson: buildSceneJson(elements),
  };
}

// ---------------------------------------------------------------------------
// 11. Timeline
// ---------------------------------------------------------------------------
function timeline(): WhiteboardTemplate {
  const elements: TemplateElementInput[] = [
    ...createTitleBlock("timeline", TITLE_X, TITLE_Y, "Timeline", "Key events across the project, left to right."),
    ...createTimeline({
      id: "timeline",
      x: TITLE_X + 40,
      y: CONTENT_Y + 60,
      width: 1000,
      milestones: [
        { label: "Kickoff", date: "Jan 6" },
        { label: "Design review", date: "Feb 3" },
        { label: "Beta", date: "Mar 10" },
        { label: "Launch", date: "Apr 21" },
      ],
      colorFamily: "indigo",
    }),
    ...createBadge("timeline-current", TITLE_X + 40 + 1000 / 3 - 20, CONTENT_Y, "We are here", "indigo"),
    createFooterHint("timeline-footer", TITLE_X, CONTENT_Y + 200, "Tip: add more markers along the line for finer-grained milestones."),
  ];
  return {
    id: "timeline",
    title: "Timeline",
    description: "A horizontal line with dated milestones and a current-position marker.",
    category: "Planning",
    sceneJson: buildSceneJson(elements),
  };
}

// ---------------------------------------------------------------------------
// 12. Weekly Planning
// ---------------------------------------------------------------------------
function weeklyPlanning(): WhiteboardTemplate {
  const days = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  const columnWidth = 150;
  const columnHeight = 460;
  const elements: TemplateElementInput[] = [
    ...createTitleBlock("week", TITLE_X, TITLE_Y, "Weekly Planning", "One column per day — top priority, notes, and anything carried over."),
  ];
  days.forEach((day, i) => {
    const x = TITLE_X + i * (columnWidth + 12);
    const { elements: colEls, contentArea } = createColumn({ id: `week-col-${i}`, x, y: CONTENT_Y, width: columnWidth, height: columnHeight, title: day, colorFamily: i >= 5 ? "gray" : "blue" });
    elements.push(...colEls);
    elements.push(
      ...createCard({ id: `week-priority-${i}`, x: contentArea.x, y: contentArea.y, width: contentArea.width, height: 80, title: "Top priority", colorFamily: "yellow", preset: "secondaryCard" }),
    );
    elements.push(
      ...createCard({ id: `week-notes-${i}`, x: contentArea.x, y: contentArea.y + 92, width: contentArea.width, height: 90, title: "Notes", colorFamily: "neutral", preset: "secondaryCard" }),
    );
    elements.push(...createBadge(`week-carryover-${i}`, contentArea.x, contentArea.y + 194, "Carry-over", "gray"));
  });
  elements.push(createFooterHint("week-footer", TITLE_X, CONTENT_Y + columnHeight + SPACING.groupGap, "Tip: mark a day's priority done by adding a check to its card title."));
  return {
    id: "weekly-planning",
    title: "Weekly Planning",
    description: "Seven day columns, each with a top-priority card, notes, and a carry-over marker.",
    category: "Planning",
    sceneJson: buildSceneJson(elements),
  };
}

// ---------------------------------------------------------------------------
// 13. Goal Planning
// ---------------------------------------------------------------------------
function goalPlanning(): WhiteboardTemplate {
  const center: [number, number] = [560, CONTENT_Y + 40];
  const branches: { title: string; body: string; family: ColorFamilyName; dx: number; dy: number }[] = [
    { title: "Why it matters", body: "Grows our core segment by 20%", family: "purple", dx: -460, dy: -40 },
    { title: "Milestones", body: "3 checkpoints, one per month", family: "blue", dx: -220, dy: 240 },
    { title: "Actions", body: "Weekly experiments, tracked", family: "green", dx: 40, dy: 240 },
    { title: "Metrics", body: "Activation rate, weekly active users", family: "teal", dx: 300, dy: 240 },
    { title: "Risks", body: "Dependent on the platform migration", family: "red", dx: 300, dy: -40 },
  ];
  const elements: TemplateElementInput[] = [
    ...createTitleBlock("goal", TITLE_X, TITLE_Y, "Goal Planning", "One main goal, broken down into why it matters, milestones, actions, metrics, and risks."),
    ...createCard({ id: "goal-main", x: center[0] - 130, y: center[1] - 55, width: 260, height: 110, title: "Grow active users 20% this quarter", colorFamily: "yellow", preset: "primaryCard" }),
    ...createBadge("goal-deadline", center[0] + 40, center[1] - 90, "Deadline: Mar 31", "orange"),
  ];
  branches.forEach((b, i) => {
    const bx = center[0] + b.dx;
    const by = center[1] + b.dy;
    elements.push(...createCard({ id: `goal-branch-${i}`, x: bx, y: by, width: 220, height: 90, title: b.title, body: b.body, colorFamily: b.family, preset: "secondaryCard" }));
    elements.push(
      ...createConnector(
        `goal-arrow-${i}`,
        [center[0] + (b.dx > 0 ? 130 : -130), center[1]],
        [bx + (b.dx > 0 ? 0 : 220), by + 45],
        "secondaryArrow",
      ),
    );
    // Structural: each branch is a real child of the main goal — see
    // docs/WHITEBOARD_CONNECTORS.md's Goal Planning row.
    bindConnector(elements, `goal-arrow-${i}`, "goal-main", `goal-branch-${i}`);
  });
  return {
    id: "goal-planning",
    title: "Goal Planning",
    description: "A main goal with why it matters, milestones, actions, metrics, risks, and a deadline.",
    category: "Planning",
    sceneJson: buildSceneJson(elements),
  };
}

// ---------------------------------------------------------------------------
// 14. Study Plan
// ---------------------------------------------------------------------------
function studyPlan(): WhiteboardTemplate {
  const subjects: { title: string; topic: string; revision: string; progress: string; family: ColorFamilyName }[] = [
    { title: "Mathematics", topic: "Integrals & series", revision: "Tue, Thu evenings", progress: "60%", family: "blue" },
    { title: "Biology", topic: "Cell division", revision: "Mon, Wed mornings", progress: "40%", family: "green" },
    { title: "History", topic: "20th century conflicts", revision: "Weekend review", progress: "75%", family: "orange" },
    { title: "English Literature", topic: "Essay structure", revision: "Fri afternoon", progress: "20%", family: "purple" },
  ];
  const rowHeight = 100;
  const elements: TemplateElementInput[] = [
    ...createTitleBlock("study", TITLE_X, TITLE_Y, "Study Plan", "One row per subject — this week's topic, revision slot, and progress."),
    createFooterHint("study-exam", TITLE_X, CONTENT_Y - 20, "Exam date: June 12"),
  ];
  subjects.forEach((s, i) => {
    const y = CONTENT_Y + i * (rowHeight + SPACING.cardGap);
    const { elements: laneEls, contentArea } = createSwimlane({ id: `study-row-${i}`, x: TITLE_X, y, width: 1000, height: rowHeight, title: s.title, colorFamily: s.family });
    elements.push(...laneEls);
    elements.push(
      ...createCard({ id: `study-topic-${i}`, x: contentArea.x, y: contentArea.y, width: 300, height: contentArea.height, title: "This week", body: s.topic, colorFamily: "neutral", preset: "secondaryCard" }),
    );
    elements.push(
      ...createCard({
        id: `study-revision-${i}`,
        x: contentArea.x + 320,
        y: contentArea.y,
        width: 300,
        height: contentArea.height,
        title: "Revision",
        body: s.revision,
        colorFamily: "neutral",
        preset: "secondaryCard",
      }),
    );
    elements.push(...createBadge(`study-progress-${i}`, contentArea.x + 640, contentArea.y + contentArea.height / 2 - 13, `${s.progress} complete`, s.family));
  });
  return {
    id: "study-plan",
    title: "Study Plan",
    description: "One row per subject, with this week's topic, revision slot, and progress — plus an exam date.",
    category: "Education",
    sceneJson: buildSceneJson(elements),
  };
}

// ---------------------------------------------------------------------------
// 15. Product Planning
// ---------------------------------------------------------------------------
function productPlanning(): WhiteboardTemplate {
  const topCards: { title: string; body: string; family: ColorFamilyName }[] = [
    { title: "Problem", body: "Users can't find saved items quickly", family: "red" },
    { title: "Audience", body: "Power users with 50+ saved items", family: "blue" },
    { title: "Value Proposition", body: "Instant search across everything saved", family: "green" },
    { title: "Success Metrics", body: "Search usage, time-to-find", family: "teal" },
  ];
  const cardWidth = 240;
  const elements: TemplateElementInput[] = [
    ...createTitleBlock("product", TITLE_X, TITLE_Y, "Product Planning", "Frame the problem, then prioritize the work across Now / Next / Later."),
  ];
  topCards.forEach((c, i) => {
    elements.push(
      ...createCard({ id: `product-frame-${i}`, x: TITLE_X + i * (cardWidth + SPACING.cardGap), y: CONTENT_Y, width: cardWidth, height: 100, title: c.title, body: c.body, colorFamily: c.family, preset: "secondaryCard" }),
    );
  });

  const boardY = CONTENT_Y + 130;
  const columns: { title: string; family: ColorFamilyName; feature: string }[] = [
    { title: "Now", family: "green", feature: "Global search bar" },
    { title: "Next", family: "yellow", feature: "Filters by type" },
    { title: "Later", family: "blue", feature: "Saved search alerts" },
  ];
  const boardColumnWidth = 300;
  columns.forEach((col, i) => {
    const x = TITLE_X + i * (boardColumnWidth + SPACING.sectionGap);
    const { elements: colEls, contentArea } = createColumn({ id: `product-col-${i}`, x, y: boardY, width: boardColumnWidth, height: 260, title: col.title, colorFamily: col.family });
    elements.push(...colEls);
    elements.push(...createCard({ id: `product-card-${i}`, x: contentArea.x, y: contentArea.y, width: contentArea.width, height: 80, title: col.feature, colorFamily: "neutral", preset: "secondaryCard" }));
  });

  elements.push(
    ...createCard({
      id: "product-risks",
      x: TITLE_X + 3 * (boardColumnWidth + SPACING.sectionGap) - SPACING.sectionGap,
      y: boardY,
      width: 260,
      height: 260,
      title: "Risks",
      body: "Search relevance may need tuning after launch",
      colorFamily: "red",
      preset: "callout",
    }),
  );

  return {
    id: "product-planning",
    title: "Product Planning",
    description: "Problem, audience, value proposition, and metrics up top; Now / Next / Later priorities and risks below.",
    category: "Software",
    sceneJson: buildSceneJson(elements),
  };
}

// ---------------------------------------------------------------------------
// 16. Meeting Agenda
// ---------------------------------------------------------------------------
function meetingAgenda(): WhiteboardTemplate {
  const items: { title: string; timebox: string }[] = [
    { title: "Welcome & goals", timebox: "5 min" },
    { title: "Updates", timebox: "10 min" },
    { title: "Discussion", timebox: "20 min" },
    { title: "Decisions", timebox: "10 min" },
    { title: "Next steps", timebox: "5 min" },
  ];
  const elements: TemplateElementInput[] = [
    ...createTitleBlock("agenda", TITLE_X, TITLE_Y, "Meeting Agenda", "Objective: align on next quarter's priorities."),
  ];
  let y = CONTENT_Y;
  items.forEach((item, i) => {
    elements.push(...createProcessStep({ id: `agenda-item-${i}`, x: TITLE_X + 30, y, width: 640, height: 64, stepNumber: i + 1, title: item.title, colorFamily: "blue" }));
    elements.push(...createBadge(`agenda-timebox-${i}`, TITLE_X + 700, y + 18, item.timebox, "gray"));
    y += 80;
  });

  elements.push(
    ...createCard({ id: "agenda-decisions", x: TITLE_X, y: y + SPACING.groupGap, width: 400, height: 110, title: "Decisions", body: "Record what was decided here", colorFamily: "green", preset: "secondaryCard" }),
  );
  elements.push(
    ...createCard({
      id: "agenda-actions",
      x: TITLE_X + 420,
      y: y + SPACING.groupGap,
      width: 400,
      height: 110,
      title: "Action items",
      body: "Owner: — · Due: — · Follow-up: —",
      colorFamily: "orange",
      preset: "secondaryCard",
    }),
  );

  return {
    id: "meeting-agenda",
    title: "Meeting Agenda",
    description: "A numbered, timeboxed agenda with a real objective, plus dedicated Decisions and Action Items sections.",
    category: "Meetings",
    sceneJson: buildSceneJson(elements),
  };
}

// ---------------------------------------------------------------------------
// 17. Software Architecture
// ---------------------------------------------------------------------------
function softwareArchitecture(): WhiteboardTemplate {
  const elements: TemplateElementInput[] = [
    ...createTitleBlock("arch", TITLE_X, TITLE_Y, "Software Architecture", "Client, API, services, data, and external systems — trust boundary shaded."),
  ];

  const client = createCard({ id: "arch-client", x: 420, y: CONTENT_Y, width: 220, height: 70, title: "Client", colorFamily: "blue", preset: "processNode" });
  const api = createCard({ id: "arch-api", x: 420, y: CONTENT_Y + 120, width: 220, height: 70, title: "API Gateway", colorFamily: "indigo", preset: "processNode" });

  // Trust boundary: a large dashed callout container behind the backend tiers.
  const boundary = createCard({
    id: "arch-boundary",
    x: 180,
    y: CONTENT_Y + 220,
    width: 700,
    height: 260,
    title: "Trust boundary — internal network",
    colorFamily: "gray",
    preset: "callout",
    titlePosition: "top-left",
  });

  const authService = createCard({ id: "arch-auth", x: 220, y: CONTENT_Y + 280, width: 200, height: 70, title: "Auth Service", colorFamily: "purple", preset: "processNode" });
  const coreService = createCard({ id: "arch-core", x: 460, y: CONTENT_Y + 280, width: 200, height: 70, title: "Core Service", colorFamily: "purple", preset: "processNode" });
  const database = createCard({ id: "arch-db", x: 220, y: CONTENT_Y + 390, width: 200, height: 70, title: "Database", colorFamily: "green", preset: "processNode" });
  const queue = createCard({ id: "arch-queue", x: 460, y: CONTENT_Y + 390, width: 200, height: 70, title: "Message Queue", colorFamily: "green", preset: "processNode" });
  const external = createCard({ id: "arch-external", x: 940, y: CONTENT_Y + 280, width: 200, height: 70, title: "External Payment API", colorFamily: "orange", preset: "secondaryCard" });

  elements.push(...client, ...api, ...boundary, ...authService, ...coreService, ...database, ...queue, ...external);

  elements.push(...createConnector("arch-arrow-1", [530, CONTENT_Y + 70], [530, CONTENT_Y + 120], "primaryArrow"));
  elements.push(...createConnector("arch-arrow-2", [500, CONTENT_Y + 190], [340, CONTENT_Y + 280], "primaryArrow"));
  elements.push(...createConnector("arch-arrow-3", [560, CONTENT_Y + 190], [560, CONTENT_Y + 280], "primaryArrow"));
  elements.push(...createConnector("arch-arrow-4", [340, CONTENT_Y + 350], [320, CONTENT_Y + 390], "primaryArrow"));
  elements.push(...createConnector("arch-arrow-5", [560, CONTENT_Y + 350], [560, CONTENT_Y + 390], "primaryArrow"));
  elements.push(...createConnector("arch-arrow-external", [660, CONTENT_Y + 315], [940, CONTENT_Y + 315], "dashedDependency"));

  // All six are real structural data-flow edges — see
  // docs/WHITEBOARD_CONNECTORS.md's Software Architecture row.
  bindConnector(elements, "arch-arrow-1", "arch-client", "arch-api");
  bindConnector(elements, "arch-arrow-2", "arch-api", "arch-auth");
  bindConnector(elements, "arch-arrow-3", "arch-api", "arch-core");
  bindConnector(elements, "arch-arrow-4", "arch-auth", "arch-db");
  bindConnector(elements, "arch-arrow-5", "arch-core", "arch-queue");
  bindConnector(elements, "arch-arrow-external", "arch-core", "arch-external");

  elements.push(
    ...createLegend("arch-legend", 940, CONTENT_Y, [
      { colorFamily: "indigo", label: "Client / API tier" },
      { colorFamily: "purple", label: "Internal service" },
      { colorFamily: "green", label: "Data tier" },
      { colorFamily: "orange", label: "External system (dashed = network call)" },
    ]),
  );

  return {
    id: "software-architecture",
    title: "Software Architecture",
    description: "Client → API → internal services → data tier, a shaded trust boundary, an external system, and a legend.",
    category: "Software",
    sceneJson: buildSceneJson(elements),
  };
}

// ---------------------------------------------------------------------------
// 18. Pros and Cons
// ---------------------------------------------------------------------------
function prosAndCons(): WhiteboardTemplate {
  const elements: TemplateElementInput[] = [
    ...createTitleBlock("proscons", TITLE_X, TITLE_Y, "Pros and Cons", "Decision: should we adopt the new pricing model?"),
  ];
  const { elements: prosEls, contentArea: prosArea } = createColumn({ id: "proscons-pros", x: TITLE_X, y: CONTENT_Y, width: 420, height: 480, title: "Pros", colorFamily: "green" });
  const { elements: consEls, contentArea: consArea } = createColumn({ id: "proscons-cons", x: TITLE_X + 440, y: CONTENT_Y, width: 420, height: 480, title: "Cons", colorFamily: "red" });
  elements.push(...prosEls, ...consEls);

  const pros = [
    { title: "Simpler to explain to customers", impact: "High impact" },
    { title: "Matches competitor pricing", impact: "Medium impact" },
  ];
  const cons = [
    { title: "Requires billing system changes", impact: "High effort" },
    { title: "May confuse existing customers", impact: "Medium risk" },
  ];
  let py = prosArea.y;
  pros.forEach((p, i) => {
    elements.push(...createCard({ id: `proscons-pro-${i}`, x: prosArea.x, y: py, width: prosArea.width, height: 80, title: p.title, colorFamily: "neutral", preset: "secondaryCard" }));
    elements.push(...createBadge(`proscons-pro-badge-${i}`, prosArea.x, py + 90, p.impact, "green"));
    py += 130;
  });
  let cy = consArea.y;
  cons.forEach((c, i) => {
    elements.push(...createCard({ id: `proscons-con-${i}`, x: consArea.x, y: cy, width: consArea.width, height: 80, title: c.title, colorFamily: "neutral", preset: "secondaryCard" }));
    elements.push(...createBadge(`proscons-con-badge-${i}`, consArea.x, cy + 90, c.impact, "red"));
    cy += 130;
  });

  elements.push(
    ...createCard({
      id: "proscons-decision",
      x: TITLE_X,
      y: CONTENT_Y + 500,
      width: 860,
      height: 90,
      title: "Final decision",
      body: "Record the decision and who made it here",
      colorFamily: "yellow",
      preset: "callout",
    }),
  );

  return {
    id: "pros-and-cons",
    title: "Pros and Cons",
    description: "A real decision title, weighted pros and cons, and a final-decision area.",
    category: "Brainstorming",
    sceneJson: buildSceneJson(elements),
  };
}

// ---------------------------------------------------------------------------
// 19. Eisenhower Matrix
// ---------------------------------------------------------------------------
function eisenhowerMatrix(): WhiteboardTemplate {
  const size = 640;
  const half = (size - SPACING.cardGap) / 2;
  const quadrants: { title: string; example: string; family: ColorFamilyName; x: number; y: number }[] = [
    { title: "Do — Urgent & Important", example: "Fix the production bug", family: "red", x: TITLE_X, y: CONTENT_Y },
    { title: "Schedule — Important, Not Urgent", example: "Plan next quarter's roadmap", family: "blue", x: TITLE_X + half + SPACING.cardGap, y: CONTENT_Y },
    { title: "Delegate — Urgent, Not Important", example: "Answer routine support tickets", family: "yellow", x: TITLE_X, y: CONTENT_Y + half + SPACING.cardGap },
    {
      title: "Eliminate — Not Urgent, Not Important",
      example: "Unnecessary status meetings",
      family: "gray",
      x: TITLE_X + half + SPACING.cardGap,
      y: CONTENT_Y + half + SPACING.cardGap,
    },
  ];
  const elements: TemplateElementInput[] = [
    ...createTitleBlock("eisenhower", TITLE_X, TITLE_Y, "Eisenhower Matrix", "Sort tasks by urgency and importance to decide what to do, schedule, delegate, or eliminate."),
  ];
  quadrants.forEach((q, i) => {
    elements.push(
      ...createCard({ id: `eisenhower-quad-${i}`, x: q.x, y: q.y, width: half, height: half, title: q.title, body: q.example, colorFamily: q.family, preset: "matrixQuadrant" }),
    );
  });
  return {
    id: "eisenhower-matrix",
    title: "Eisenhower Matrix",
    description: "Urgent/Important quadrants — Do, Schedule, Delegate, Eliminate — each with a real example task.",
    category: "Planning",
    sceneJson: buildSceneJson(elements),
  };
}

// ---------------------------------------------------------------------------
// 20. Customer Persona
// ---------------------------------------------------------------------------
function customerPersona(): WhiteboardTemplate {
  const elements: TemplateElementInput[] = [
    ...createTitleBlock("persona", TITLE_X, TITLE_Y, "Customer Persona", "A composite sketch of a real user segment — replace with your own research."),
    ...createPersonaCard({ id: "persona", x: TITLE_X, y: CONTENT_Y, name: "Jordan Lee, 34", role: "Operations Manager", colorFamily: "purple" }),
    ...createCard({
      id: "persona-quote",
      x: TITLE_X,
      y: CONTENT_Y + 340,
      width: 260,
      height: 100,
      title: "Quote",
      body: "“I just need this to work without me thinking about it.”",
      colorFamily: "purple",
      preset: "callout",
    }),
  ];

  const traits: { title: string; body: string; family: ColorFamilyName; x: number; y: number }[] = [
    { title: "Goals", body: "Ship reports on time without manual work", family: "green", x: 700, y: CONTENT_Y },
    { title: "Needs", body: "A dashboard that just shows what changed", family: "blue", x: 700, y: CONTENT_Y + 150 },
    { title: "Frustrations", body: "Too many tools that don't talk to each other", family: "red", x: 700, y: CONTENT_Y + 300 },
    { title: "Motivations", body: "Wants to look good in front of leadership", family: "yellow", x: 320, y: CONTENT_Y + 340 },
  ];
  traits.forEach((t, i) => {
    elements.push(...createCard({ id: `persona-trait-${i}`, x: t.x, y: t.y, width: 340, height: 130, title: t.title, body: t.body, colorFamily: t.family, preset: "secondaryCard" }));
  });

  elements.push(
    ...createCard({
      id: "persona-scenario",
      x: 700,
      y: CONTENT_Y + 450,
      width: 340,
      height: 110,
      title: "Scenario",
      body: "Monday morning: pulls last week's numbers before the team stand-up.",
      colorFamily: "neutral",
      preset: "secondaryCard",
    }),
  );

  return {
    id: "customer-persona",
    title: "Customer Persona",
    description: "Photo placeholder, quote, and goals/needs/frustrations/motivations/scenario for a real user segment.",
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
