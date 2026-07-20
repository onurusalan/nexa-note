/**
 * Phase 9 — richer, typed gallery metadata for the 20 built-in
 * templates: "best for" guidance, included sections, and search
 * keywords. None of this existed on `WhiteboardTemplate` before this
 * phase (it only ever had `id`/`title`/`description`/`category`/
 * `sceneJson`) — genuinely new fields, added here rather than
 * scraped from visible template text at runtime, so the gallery's
 * "included sections" list is reliable and doesn't silently drift if
 * a template's on-canvas wording changes. See
 * docs/WHITEBOARD_TEMPLATE_GALLERY.md.
 */

export interface TemplateGalleryMetadata {
  bestFor: string;
  includedSections: readonly string[];
  keywords: readonly string[];
}

export const TEMPLATE_GALLERY_METADATA: Record<string, TemplateGalleryMetadata> = {
  "kanban-board": {
    bestFor: "Tracking work items through stages, from backlog to done.",
    includedSections: ["Backlog", "To Do", "In Progress", "Review", "Done"],
    keywords: ["kanban", "board", "workflow", "tasks", "agile"],
  },
  "swot-analysis": {
    bestFor: "Evaluating strengths, weaknesses, opportunities, and threats for a decision.",
    includedSections: ["Strengths", "Weaknesses", "Opportunities", "Threats"],
    keywords: ["swot", "analysis", "strategy", "decision"],
  },
  "retro-board": {
    bestFor: "Team retrospectives — what went well, what to improve, and action items.",
    includedSections: ["Went Well", "Could Improve", "Action Items"],
    keywords: ["retrospective", "retro", "sprint", "agile", "team"],
  },
  "mind-map": {
    bestFor: "Brainstorming a topic by branching out into related ideas.",
    includedSections: ["Central topic", "Branches"],
    keywords: ["mind map", "brainstorm", "ideas", "branches"],
  },
  "flowchart-starter": {
    bestFor: "Mapping a process step by step, including a decision point.",
    includedSections: ["Start", "Process step", "Decision", "End", "Legend"],
    keywords: ["flowchart", "process", "flow", "diagram", "decision", "süreç"],
  },
  "project-roadmap": {
    bestFor: "Planning milestones across quarters, grouped by workstream.",
    includedSections: ["Q1", "Q2", "Q3", "Q4", "Legend"],
    keywords: ["roadmap", "planning", "milestones", "quarters", "timeline"],
  },
  "user-journey": {
    bestFor: "Mapping a user's actions, thoughts, and emotions across stages.",
    includedSections: ["Awareness", "Consideration", "Purchase", "Retention", "Emotional curve"],
    keywords: ["user journey", "ux", "customer", "experience", "müşteri"],
  },
  "business-model-canvas": {
    bestFor: "Sketching a business model's key building blocks in one view.",
    includedSections: [
      "Key Partners",
      "Key Activities",
      "Value Propositions",
      "Customer Relationships",
      "Customer Segments",
      "Key Resources",
      "Channels",
      "Cost Structure",
      "Revenue Streams",
    ],
    keywords: ["business model canvas", "bmc", "strategy", "business"],
  },
  "organization-chart": {
    bestFor: "Showing reporting lines from leadership down to teams.",
    includedSections: ["Leadership", "Teams"],
    keywords: ["org chart", "organization", "hierarchy", "reporting", "team"],
  },
  "decision-tree": {
    bestFor: "Working through a single decision and its Yes/No outcomes.",
    includedSections: ["Decision", "Yes outcome", "No outcome", "Criteria"],
    keywords: ["decision tree", "decision", "yes no", "branch", "evet hayır"],
  },
  timeline: {
    bestFor: "Laying out dated milestones along a single horizontal line.",
    includedSections: ["Milestones", "Current position marker"],
    keywords: ["timeline", "milestones", "dates", "schedule"],
  },
  "weekly-planning": {
    bestFor: "Planning a week day by day, with priorities and notes.",
    includedSections: ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"],
    keywords: ["weekly planning", "week", "schedule", "planning"],
  },
  "goal-planning": {
    bestFor: "Breaking one goal down into why it matters, milestones, actions, metrics, and risks.",
    includedSections: ["Main goal", "Why it matters", "Milestones", "Actions", "Metrics", "Risks"],
    keywords: ["goal", "planning", "okr", "objective"],
  },
  "study-plan": {
    bestFor: "Organizing study subjects, revision slots, and an exam date.",
    includedSections: ["Subjects", "Revision slots", "Progress markers", "Exam date"],
    keywords: ["study plan", "exam", "revision", "education", "school"],
  },
  "product-planning": {
    bestFor: "Framing a product problem, audience, value proposition, and roadmap priorities.",
    includedSections: ["Problem", "Audience", "Value proposition", "Metrics", "Now", "Next", "Later", "Risks"],
    keywords: ["product planning", "roadmap", "now next later", "product"],
  },
  "meeting-agenda": {
    bestFor: "Structuring a meeting with timeboxed items, decisions, and action items.",
    includedSections: ["Objective", "Agenda items", "Decisions", "Action items"],
    keywords: ["meeting", "agenda", "toplantı"],
  },
  "software-architecture": {
    bestFor: "Diagramming a system's client, API, services, data tier, and external dependencies.",
    includedSections: ["Client", "API Gateway", "Internal services", "Data tier", "External system", "Trust boundary", "Legend"],
    keywords: ["software architecture", "architecture", "system design", "diagram"],
  },
  "pros-and-cons": {
    bestFor: "Weighing a decision's pros and cons side by side.",
    includedSections: ["Pros", "Cons", "Final decision"],
    keywords: ["pros and cons", "decision", "weighing"],
  },
  "eisenhower-matrix": {
    bestFor: "Prioritizing tasks by urgency and importance.",
    includedSections: ["Urgent & Important", "Not Urgent & Important", "Urgent & Not Important", "Not Urgent & Not Important"],
    keywords: ["eisenhower", "priority", "matrix", "urgent important"],
  },
  "customer-persona": {
    bestFor: "Documenting a customer persona's goals, needs, frustrations, and motivations.",
    includedSections: ["Profile", "Goals", "Needs", "Frustrations", "Motivations", "Quote", "Scenario"],
    keywords: ["persona", "customer", "ux research", "user research"],
  },
};

export function getTemplateGalleryMetadata(templateId: string): TemplateGalleryMetadata | null {
  return TEMPLATE_GALLERY_METADATA[templateId] ?? null;
}

export type TemplateComplexity = "simple" | "medium" | "advanced";

interface ComplexityInput {
  type: string;
  isDeleted?: boolean;
  startBinding?: unknown;
  endBinding?: unknown;
}

/**
 * A deterministic complexity classification from real scene
 * characteristics — never a manually assigned, potentially
 * inconsistent value. `score = liveElementCount + structuralConnectorCount × 3`
 * (a bound connector adds more to a template's real cognitive load
 * than one more static shape does — following a relationship costs
 * more attention than reading one more card). Thresholds
 * (`simple ≤ 25`, `medium ≤ 45`, else `advanced`) were picked by
 * computing this score across all 20 real built-in templates and
 * choosing round cut points that land templates where they visibly
 * belong (e.g. SWOT/Eisenhower/Timeline as simple; Software
 * Architecture/Weekly Planning/User Journey as advanced) — not
 * picked to hit a target distribution.
 */
export function computeTemplateComplexity(elements: readonly ComplexityInput[]): TemplateComplexity {
  const live = elements.filter((el) => !el.isDeleted);
  const liveCount = live.length;
  const structuralConnectorCount = live.filter((el) => el.type === "arrow" && el.startBinding && el.endBinding).length;
  const score = liveCount + structuralConnectorCount * 3;
  if (score <= 25) return "simple";
  if (score <= 45) return "medium";
  return "advanced";
}
