/**
 * Written-exam logic with no DOM access: indexing the bank, self-marking, finding gaps,
 * building mock papers and writing the teach-back prompt for Claude.
 *
 * A question is marked in sections: one for a short or diagnostic question, one per lettered part
 * of a scenario. A marking scheme may offer more marks than a section is worth ("any four of these"),
 * so a section's score is capped at its marks.
 */

import { shuffle } from "./text.js";

export const CONFIDENCE = { 1: "Guessing", 2: "Unsure", 3: "Sure" };
export const KIND_LABELS = { diagnostic: "Quick check", short: "Short answer", scenario: "Scenario" };
export const TOOL_LABELS = {
  "code-fix": "Tools: write a safe fix",
  "read-output": "Tools: read the output",
  "choose-tool": "Tools: choose a tool",
  "write-yara": "Tools: write a YARA rule"
};

const SECURE_FROM = 0.8;
const GAP_BELOW = 0.5;
const OVERCONFIDENT_BELOW = 0.6;
const MINUTES_PER_MARK = 1.2;

/** Joins the written topics to the shared chapters and concepts, so every id can be looked up. */
export function indexWrittenBank(written, { chapters, concepts }) {
  const topics = [...written.topics].sort((a, b) => a.chapter - b.chapter);
  const conceptById = new Map(concepts.map(c => [c.id, c]));
  const chapterName = new Map(chapters.map(c => [c.id, c.name]));
  for (const topic of topics) {
    chapterName.set(topic.chapter, topic.name);
    for (const concept of topic.concepts ?? []) conceptById.set(concept.id, { ...concept, chapter: topic.chapter });
  }
  const questions = topics.flatMap(topic => topic.questions.map(q => ({ ...q, chapter: topic.chapter })));
  const conceptIds = [];
  for (const q of questions) for (const id of q.concepts) if (!conceptIds.includes(id)) conceptIds.push(id);
  conceptIds.sort((a, b) => conceptById.get(a).chapter - conceptById.get(b).chapter);
  return {
    topics,
    questions,
    questionById: new Map(questions.map(q => [q.id, q])),
    conceptById,
    chapterName,
    conceptIds,
    questionsFor: conceptId => questions.filter(q => q.concepts.includes(conceptId))
  };
}

/** The parts of a question that are marked separately. */
export function sectionsOf(question) {
  if (question.kind === "scenario") return question.parts.map(part => ({ ...part, key: part.label }));
  const { prompt, marks, scheme, modelAnswer, modelCode } = question;
  return [{ key: "main", label: "", prompt, marks, scheme, modelAnswer, modelCode }];
}

/** Marks for one section from the indexes of the scheme points ticked, capped at the section's marks. */
export function sectionScore(section, ticked = []) {
  const total = ticked.reduce((sum, i) => sum + (section.scheme[i]?.marks ?? 0), 0);
  return Math.min(total, section.marks);
}

/** { got, outOf } for a whole question; ticks maps section key to ticked point indexes. */
export function questionScore(question, ticks = {}) {
  return sectionsOf(question).reduce(
    (acc, section) => ({ got: acc.got + sectionScore(section, ticks[section.key]), outOf: acc.outOf + section.marks }),
    { got: 0, outOf: 0 }
  );
}

/**
 * How a concept stands, from the last saved mark on each of its questions.
 *   status: "unchecked" | "gap" | "shaky" | "secure"
 *   overconfident: true if you were Sure on a question and scored below 60%
 */
export function conceptStatus(bankIndex, conceptId, lastResult) {
  const results = bankIndex.questionsFor(conceptId).map(q => lastResult(q.id)).filter(Boolean);
  if (!results.length) return { status: "unchecked", average: null, answered: 0, overconfident: false };
  const fractions = results.map(r => r.got / r.outOf);
  const average = fractions.reduce((sum, f) => sum + f, 0) / fractions.length;
  const overconfident = results.some(r => r.conf === 3 && r.got / r.outOf < OVERCONFIDENT_BELOW);
  const status = average >= SECURE_FROM ? "secure" : average >= GAP_BELOW ? "shaky" : "gap";
  return { status, average, answered: results.length, overconfident };
}

/** True if a concept needs more work: a gap, shaky, or answered with misplaced confidence. */
export function needsWork(status) {
  return status.status === "gap" || status.status === "shaky" || status.overconfident;
}

/** Concepts that need work, weakest first (overconfidence counts as an extra 20% down). */
export function gapConcepts(bankIndex, lastResult) {
  return bankIndex.conceptIds
    .map(id => ({ id, ...conceptStatus(bankIndex, id, lastResult) }))
    .filter(needsWork)
    .sort((a, b) => (a.average - (a.overconfident ? 0.2 : 0)) - (b.average - (b.overconfident ? 0.2 : 0)));
}

/** The diagnostic sweep: one quick check per concept, unanswered ones first, in chapter order. */
export function sweepQueue(bankIndex, lastResult, { includeDone = false } = {}) {
  const diagnostics = bankIndex.questions.filter(q => q.kind === "diagnostic");
  const todo = diagnostics.filter(q => !lastResult(q.id));
  return includeDone ? [...todo, ...diagnostics.filter(q => lastResult(q.id))] : todo;
}

/**
 * Deeper questions on the given concepts: unanswered first, then the lowest scores.
 * The concepts' quick checks go last, so the run ends by checking the basics again.
 */
export function practiceQueue(bankIndex, conceptIds, lastResult) {
  const wanted = new Set(conceptIds);
  const touches = q => q.concepts.some(id => wanted.has(id));
  const fraction = q => (lastResult(q.id) ? lastResult(q.id).got / lastResult(q.id).outOf : -1);
  const deeper = bankIndex.questions.filter(q => q.kind !== "diagnostic" && touches(q)).sort((a, b) => fraction(a) - fraction(b));
  const checks = bankIndex.questions.filter(q => q.kind === "diagnostic" && touches(q));
  return [...deeper, ...checks];
}

/**
 * A mock paper: short and scenario questions drawn from the chosen chapters, spread across topics
 * as evenly as the counts allow, short questions first.
 */
export function buildMockPaper(bankIndex, { chapters, shortCount, scenarioCount }, random = Math.random) {
  const pick = (kind, count) => {
    const byChapter = chapters.map(ch => shuffle(bankIndex.questions.filter(q => q.kind === kind && q.chapter === ch), random));
    const order = shuffle(byChapter.map((_, i) => i), random);
    const picked = [];
    while (picked.length < count && byChapter.some(list => list.length)) {
      for (const i of order) if (picked.length < count && byChapter[i].length) picked.push(byChapter[i].shift());
    }
    return picked.sort((a, b) => a.chapter - b.chapter);
  };
  const questions = [...pick("short", shortCount), ...pick("scenario", scenarioCount)];
  const marks = questions.reduce((sum, q) => sum + q.marks, 0);
  return { questions, marks, minutes: suggestedMinutes(marks) };
}

/** About 1.2 minutes a mark, rounded up to 5 minutes. */
export function suggestedMinutes(marks) {
  return Math.max(5, Math.ceil((marks * MINUTES_PER_MARK) / 5) * 5);
}

/** "mm:ss", or "-mm:ss" once time has run out. */
export function formatClock(seconds) {
  const sign = seconds < 0 ? "-" : "";
  const s = Math.abs(Math.round(seconds));
  return `${sign}${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}

/**
 * The prompt to paste into Claude. It asks Claude to mark against the scheme, then probe the gaps
 * with follow-up questions until the student can explain them.
 *   record: { conf, answers: { key: text }, ticks: { key: [index] } }
 */
export function teachBackPrompt(bankIndex, question, record) {
  const sections = sectionsOf(question);
  const { got, outOf } = questionScore(question, record.ticks);
  const lines = [
    "I'm revising for my CSSP (Cybersecurity and Secure Programming) written exam, a pen-and-paper paper. I answered the question below, then marked myself against the marking scheme. Please act as my examiner, then my tutor.",
    "",
    "1. Mark my answer strictly against the marking scheme. For each point, say whether my answer earns it, quoting my words. Don't give credit for points I only hinted at.",
    "2. Tell me which points I missed, and whether my self-mark was too generous or too harsh.",
    "3. Then ask me 2–3 follow-up \"why\" or \"what if\" questions about what I missed, one at a time, and wait for my reply each time. Don't give me the answer until I've tried to explain it in my own words.",
    "4. Finish with one line on what I now understand and one line on what I still need to work on.",
    "",
    "Stay within the marking scheme and my lecture slides. If you add anything beyond them, say so.",
    "",
    `Topic: Chapter ${question.chapter}, ${bankIndex.chapterName.get(question.chapter)}`,
    `Concepts: ${question.concepts.map(id => bankIndex.conceptById.get(id)?.name ?? id).join("; ")}`,
    `Question type: ${KIND_LABELS[question.kind]}, ${question.marks} marks`,
    `My confidence before answering: ${record.conf ? `${CONFIDENCE[record.conf]} (${record.conf} of 3)` : "not given"}`,
    ""
  ];
  if (question.kind === "scenario") lines.push(`Scenario: ${question.title}`, question.case, "");
  if (question.exhibit) lines.push(`${question.exhibit.caption}:`, ...question.exhibit.lines.map(l => `    ${l}`), "");
  if (question.note) lines.push(`Note: ${question.note}`, "");

  for (const section of sections) {
    const heading = section.label ? `Part (${section.label})` : "Question";
    const answer = (record.answers?.[section.key] ?? "").trim();
    const ticked = new Set(record.ticks?.[section.key] ?? []);
    lines.push(
      `${heading} [${section.marks} marks]: ${section.prompt}`,
      "",
      "My answer:",
      answer || "(I wrote this on paper. I'll type or paste it in my next message: please wait for it before marking.)",
      "",
      `Marking scheme (my score is capped at ${section.marks}):`,
      ...section.scheme.map((p, index) => `- [${p.marks} mark${p.marks === 1 ? "" : "s"}${p.extraCredit ? ", extra credit" : ""}] ${p.point} (${p.source})${ticked.has(index) ? "  <- I ticked this" : ""}`),
      `My self-mark for this ${section.label ? "part" : "question"}: ${sectionScore(section, [...ticked])} / ${section.marks}`,
      "",
      "Model answer (for you to mark with; don't show it to me until the end):",
      section.modelAnswer,
      ...(section.modelCode ? ["", `${section.modelCode.caption}:`, ...section.modelCode.lines.map(l => `    ${l}`)] : []),
      ""
    );
  }
  if (question.mistakes?.length) lines.push("Common mistakes to watch for:", ...question.mistakes.map(m => `- ${m}`), "");
  lines.push(`My total self-mark: ${got} / ${outOf}`);
  return lines.join("\n");
}
