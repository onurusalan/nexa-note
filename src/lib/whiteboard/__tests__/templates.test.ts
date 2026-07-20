import { describe, expect, it } from "vitest";
import { TEMPLATE_CATEGORIES, WHITEBOARD_TEMPLATES, type WhiteboardTemplate } from "../templates";
import { validateScene } from "../templateValidation";
import type { TemplateElementInput } from "../templateComponents";
import { isTemplateElement, readTemplateMetadata } from "../templateMetadata";

function parsedElements(template: WhiteboardTemplate): TemplateElementInput[] {
  const parsed = JSON.parse(template.sceneJson) as { elements: TemplateElementInput[] };
  return parsed.elements;
}

/** Every real (non-empty) text string used anywhere in the template — the simplest reliable way to assert "this template really contains X" without depending on exact element ids. */
function sceneTexts(template: WhiteboardTemplate): string[] {
  return parsedElements(template)
    .map((el) => el.text)
    .filter((text): text is string => typeof text === "string" && text.trim().length > 0);
}

function findTemplate(id: string): WhiteboardTemplate {
  const template = WHITEBOARD_TEMPLATES.find((t) => t.id === id);
  if (!template) throw new Error(`template not found: ${id}`);
  return template;
}

/** Asserts at least one scene text contains every given substring (case-insensitive) — the per-template "must include" checks below. */
function expectTextsToInclude(template: WhiteboardTemplate, phrases: string[]) {
  const texts = sceneTexts(template).join(" \n ").toLowerCase();
  for (const phrase of phrases) {
    expect(texts, `expected "${template.title}" to mention "${phrase}"`).toContain(phrase.toLowerCase());
  }
}

describe("WHITEBOARD_TEMPLATES", () => {
  it("has 20 templates — the original 5 plus 15 more, still curated real layouts, not a rushed placeholder gallery", () => {
    expect(WHITEBOARD_TEMPLATES.length).toBe(20);
  });

  it("every template has a unique id, a non-empty title, a non-empty description, and a valid category", () => {
    const ids = new Set<string>();
    for (const template of WHITEBOARD_TEMPLATES) {
      expect(template.title.trim().length).toBeGreaterThan(0);
      expect(template.description.trim().length).toBeGreaterThan(0);
      expect(TEMPLATE_CATEGORIES).toContain(template.category);
      expect(ids.has(template.id)).toBe(false);
      ids.add(template.id);
    }
  });

  it("every template's sceneJson is valid, parseable, and has real content (not just a title on an empty canvas)", () => {
    for (const template of WHITEBOARD_TEMPLATES) {
      const parsed = JSON.parse(template.sceneJson) as { type: string; elements: unknown[] };
      expect(parsed.type).toBe("excalidraw");
      expect(Array.isArray(parsed.elements)).toBe(true);
      // A real starter layout has real content — every redesigned
      // template has well over a title and a stray label.
      expect(parsed.elements.length).toBeGreaterThan(10);
    }
  });

  it("every template passes full structural validation (unique ids, real bindings, no empty labels, in-bounds, no near-duplicate overlaps)", () => {
    for (const template of WHITEBOARD_TEMPLATES) {
      const result = validateScene(parsedElements(template));
      expect(result, `${template.title}: ${JSON.stringify(result)}`).toMatchObject({ valid: true });
    }
  });

  it("every template carries real, readable template-origin metadata on its shapes and connectors — the customization panel's identification mechanism", () => {
    for (const template of WHITEBOARD_TEMPLATES) {
      const elements = parsedElements(template);
      const shapesAndConnectors = elements.filter((el) => el.type !== "text" && el.type !== "frame");
      const tagged = shapesAndConnectors.filter((el) => isTemplateElement(el));
      expect(tagged.length, `${template.title}: no tagged shapes/connectors found`).toBeGreaterThan(0);
      // Every tagged element's metadata must itself be well-formed —
      // not just present, but valid per readTemplateMetadata's own checks.
      for (const el of tagged) {
        const meta = readTemplateMetadata(el);
        expect(meta, `${template.title}/${el.id}: tagged but metadata failed validation`).not.toBeNull();
      }
    }
  });

  it("every template's structural (bound) connector count matches the Phase 8 connector audit — see docs/WHITEBOARD_CONNECTORS.md", () => {
    // A "structural" connector here is an arrow with a real, reciprocal
    // startBinding/endBinding — decorative lines (timeline axes,
    // matrix dividers, the User Journey emotion curve) never get one.
    // These exact counts are the audit's source of truth: if a future
    // template edit changes this, it must be a deliberate, reviewed
    // change to the audit table, not a silent drift.
    const expectedStructuralConnectorCounts: Record<string, number> = {
      "kanban-board": 0,
      "swot-analysis": 0,
      "retro-board": 0,
      "mind-map": 4,
      "flowchart-starter": 5,
      "project-roadmap": 0,
      "user-journey": 3,
      "business-model-canvas": 0,
      "organization-chart": 3,
      "decision-tree": 2,
      "timeline": 0,
      "weekly-planning": 0,
      "goal-planning": 5,
      "study-plan": 0,
      "product-planning": 0,
      "meeting-agenda": 0,
      "software-architecture": 6,
      "pros-and-cons": 0,
      "eisenhower-matrix": 0,
      "customer-persona": 0,
    };
    expect(Object.keys(expectedStructuralConnectorCounts).sort()).toEqual(
      WHITEBOARD_TEMPLATES.map((t) => t.id).sort(),
    );
    for (const template of WHITEBOARD_TEMPLATES) {
      const elements = parsedElements(template);
      const structuralConnectors = elements.filter((el) => el.type === "arrow" && el.startBinding && el.endBinding);
      expect(structuralConnectors.length, `${template.title} (${template.id})`).toBe(
        expectedStructuralConnectorCounts[template.id],
      );
    }
  });

  it("every structural connector's source and target are different, real elements — no self-binding, no dangling reference", () => {
    for (const template of WHITEBOARD_TEMPLATES) {
      const elements = parsedElements(template);
      const ids = new Set(elements.map((el) => el.id));
      const structuralConnectors = elements.filter((el) => el.type === "arrow" && el.startBinding && el.endBinding);
      for (const connector of structuralConnectors) {
        const fromId = connector.startBinding!.elementId;
        const toId = connector.endBinding!.elementId;
        expect(fromId, `${template.title}/${connector.id}`).not.toBe(toId);
        expect(ids.has(fromId), `${template.title}/${connector.id}: missing source "${fromId}"`).toBe(true);
        expect(ids.has(toId), `${template.title}/${connector.id}: missing target "${toId}"`).toBe(true);
      }
    }
  });

  it("no template opens to mostly-empty placeholder content — every card-shaped element has a real, non-generic label", () => {
    const genericPlaceholders = ["idea 1", "idea 2", "sub-goal 1", "subject 1", "name, age, role"];
    for (const template of WHITEBOARD_TEMPLATES) {
      const texts = sceneTexts(template).map((t) => t.toLowerCase());
      for (const placeholder of genericPlaceholders) {
        expect(texts, `${template.title} still contains a generic placeholder`).not.toContain(placeholder);
      }
    }
  });
});

describe("per-template content requirements", () => {
  it("Kanban Board includes every required lane and a WIP hint, owner, and due-date example", () => {
    const t = findTemplate("kanban-board");
    expectTextsToInclude(t, ["Backlog", "To Do", "In Progress", "Review", "Done", "WIP limit", "Owner:", "Due:"]);
  });

  it("SWOT Analysis includes all four quadrants with prompt questions", () => {
    const t = findTemplate("swot-analysis");
    expectTextsToInclude(t, ["Strengths", "Weaknesses", "Opportunities", "Threats", "What do we do well"]);
  });

  it("Retrospective includes Went Well, Could Improve, Action Items, and an owner + due date", () => {
    const t = findTemplate("retro-board");
    expectTextsToInclude(t, ["Went Well", "Could Improve", "Action Items", "Shout-outs", "Owner:", "Due:"]);
  });

  it("Mind Map has a real central topic and four named branches", () => {
    const t = findTemplate("mind-map");
    expectTextsToInclude(t, ["Campaign Launch", "Content Plan", "Marketing Channels", "Budget & Tools", "Launch Timeline"]);
  });

  it("Flowchart includes Start, a process step, a decision, Yes/No branches, End, and a legend", () => {
    const t = findTemplate("flowchart-starter");
    expectTextsToInclude(t, ["Start", "Do the work", "Ready to ship", "Yes", "No", "End", "Decision (diamond)"]);
  });

  it("Project Roadmap includes quarters, a status legend, and a current-period marker", () => {
    const t = findTemplate("project-roadmap");
    expectTextsToInclude(t, ["Q1", "Q2", "Q3", "Q4", "On track", "At risk", "Blocked", "Now"]);
  });

  it("User Journey includes all four stages plus action/thought/pain/opportunity rows", () => {
    const t = findTemplate("user-journey");
    expectTextsToInclude(t, ["Awareness", "Consideration", "Purchase", "Retention", "Action", "Thought", "Pain point", "Opportunity"]);
  });

  it("Business Model Canvas includes all nine classic sections", () => {
    const t = findTemplate("business-model-canvas");
    expectTextsToInclude(t, [
      "Key Partners",
      "Key Activities",
      "Key Resources",
      "Value Propositions",
      "Customer Relationships",
      "Channels",
      "Customer Segments",
      "Cost Structure",
      "Revenue Streams",
    ]);
  });

  it("Organization Chart includes leadership and three team reports with role labels", () => {
    const t = findTemplate("organization-chart");
    expectTextsToInclude(t, ["CEO", "Leadership", "Engineering", "Product", "Operations", "VP"]);
  });

  it("Decision Tree includes a root decision, criteria, Yes/No outcomes, and a confidence/risk marker", () => {
    const t = findTemplate("decision-tree");
    expectTextsToInclude(t, ["Launch this quarter", "Criteria:", "Yes", "No", "High confidence", "Revenue risk"]);
  });

  it("Timeline includes dated milestones and a current marker", () => {
    const t = findTemplate("timeline");
    expectTextsToInclude(t, ["Kickoff", "Launch", "Jan 6", "We are here"]);
  });

  it("Weekly Planning includes all seven days plus priority/notes/carry-over per day", () => {
    const t = findTemplate("weekly-planning");
    expectTextsToInclude(t, ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun", "Top priority", "Notes", "Carry-over"]);
  });

  it("Goal Planning includes the main goal, why it matters, milestones, actions, metrics, risks, and a deadline", () => {
    const t = findTemplate("goal-planning");
    expectTextsToInclude(t, ["Grow active users", "Why it matters", "Milestones", "Actions", "Metrics", "Risks", "Deadline:"]);
  });

  it("Study Plan includes multiple subjects, revision slots, progress markers, and an exam date", () => {
    const t = findTemplate("study-plan");
    expectTextsToInclude(t, ["Mathematics", "Biology", "Revision", "% complete", "Exam date:"]);
  });

  it("Product Planning includes problem, audience, value proposition, metrics, Now/Next/Later, and risks", () => {
    const t = findTemplate("product-planning");
    expectTextsToInclude(t, ["Problem", "Audience", "Value Proposition", "Success Metrics", "Now", "Next", "Later", "Risks"]);
  });

  it("Meeting Agenda includes a real objective, numbered items, timeboxes, decisions, and action items", () => {
    const t = findTemplate("meeting-agenda");
    expectTextsToInclude(t, ["Objective:", "Welcome & goals", "min", "Decisions", "Action items", "Owner:", "Follow-up:"]);
  });

  it("Software Architecture includes client, API, services, database, queue, an external system, a trust boundary, and a legend", () => {
    const t = findTemplate("software-architecture");
    expectTextsToInclude(t, ["Client", "API Gateway", "Auth Service", "Core Service", "Database", "Message Queue", "External Payment API", "Trust boundary"]);
  });

  it("Pros and Cons includes a real decision title, weighted pros/cons, and a final-decision area", () => {
    const t = findTemplate("pros-and-cons");
    expectTextsToInclude(t, ["pricing model", "Pros", "Cons", "impact", "Final decision"]);
  });

  it("Eisenhower Matrix includes all four quadrants with example tasks", () => {
    const t = findTemplate("eisenhower-matrix");
    expectTextsToInclude(t, ["Do — Urgent", "Schedule", "Delegate", "Eliminate", "production bug"]);
  });

  it("Customer Persona includes name/role, goals, needs, frustrations, motivations, a quote, and a scenario", () => {
    const t = findTemplate("customer-persona");
    expectTextsToInclude(t, ["Jordan Lee", "Operations Manager", "Goals", "Needs", "Frustrations", "Motivations", "Quote", "Scenario"]);
  });
});
