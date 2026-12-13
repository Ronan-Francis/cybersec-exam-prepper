/**
 * Written mode's logic: self-marking, gap-finding, the run queues, mock papers, the teach-back prompt and saved progress.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { loadData, seededRandom } from "./helpers.js";
import { indexWrittenBank, sectionsOf, sectionScore, questionScore, conceptStatus, gapConcepts, sweepQueue, practiceQueue, buildMockPaper, suggestedMinutes, formatClock, teachBackPrompt } from "../js/core/written.js";
import { createWrittenProgress } from "../js/storage/written-progress.js";

const data = await loadData();
const bank = indexWrittenBank(data.written, data);
const short = bank.questionById.get("w11-s1");
const scenario = bank.questionById.get("w11-x1");

/** A lastResult lookup from a plain object of { id: { got, outOf, conf } }. */
const results = map => id => map[id] ?? null;

test("the bank joins written topics to the shared chapters and concepts", () => {
  assert.equal(bank.chapterName.get(11), "SQL injection");
  assert.equal(bank.chapterName.get(1), data.chapters[0].name);
  assert.equal(bank.conceptById.get("sqli-separation").chapter, 11);
  assert.ok(bank.conceptIds.length >= 17);
});

test("a short question is one section; a scenario has one per part", () => {
  assert.deepEqual(sectionsOf(short).map(s => s.key), ["main"]);
  assert.deepEqual(sectionsOf(scenario).map(s => s.key), ["a", "b", "c"]);
});

test("a section's score adds the ticked points and is capped at its marks", () => {
  const [part] = sectionsOf(scenario);
  assert.equal(sectionScore(part, []), 0);
  assert.equal(sectionScore(part, [0, 1]), 2);
  assert.equal(sectionScore(part, part.scheme.map((_, i) => i)), part.marks);
  const all = Object.fromEntries(sectionsOf(scenario).map(s => [s.key, s.scheme.map((_, i) => i)]));
  assert.deepEqual(questionScore(scenario, all), { got: scenario.marks, outOf: scenario.marks });
});

test("a concept's status comes from its last marks, and being sure but wrong counts as overconfident", () => {
  assert.equal(conceptStatus(bank, "sqli-separation", results({})).status, "unchecked");
  const sureButWrong = results({ "w11-d1": { got: 1, outOf: 3, conf: 3 } });
  const status = conceptStatus(bank, "sqli-separation", sureButWrong);
  assert.equal(status.status, "gap");
  assert.ok(status.overconfident);
  assert.equal(conceptStatus(bank, "sqli-separation", results({ "w11-d1": { got: 3, outOf: 3, conf: 1 } })).status, "secure");
  const overconfidentOnly = results({ "w11-d2": { got: 3, outOf: 3, conf: 3 }, "w11-s2": { got: 2, outOf: 4, conf: 3 } });
  assert.ok(conceptStatus(bank, "sqli-structure", overconfidentOnly).overconfident);
});

test("gaps are listed weakest first and leave out secure and unchecked concepts", () => {
  const last = results({
    "w11-d1": { got: 3, outOf: 3, conf: 2 },
    "w11-d2": { got: 1, outOf: 3, conf: 2 },
    "w11-d3": { got: 2, outOf: 4, conf: 2 }
  });
  assert.deepEqual(gapConcepts(bank, last).map(g => g.id), ["sqli-structure", "sqli-boundary"]);
  const sure = results({ "w11-d2": { got: 1, outOf: 3, conf: 2 }, "w11-d3": { got: 2, outOf: 4, conf: 3 } });
  assert.deepEqual(gapConcepts(bank, sure).map(g => g.id), ["sqli-boundary", "sqli-structure"], "overconfidence ranks a concept as weaker");
});

test("the sweep has one quick check per concept and puts unanswered ones first", () => {
  const all = sweepQueue(bank, results({}));
  assert.ok(all.every(q => q.kind === "diagnostic"));
  assert.equal(all.length, bank.questions.filter(q => q.kind === "diagnostic").length);
  const done = { "w11-d1": { got: 3, outOf: 3, conf: 3 } };
  assert.ok(!sweepQueue(bank, results(done)).some(q => q.id === "w11-d1"));
  assert.equal(sweepQueue(bank, results(done), { includeDone: true }).at(-1).id, "w11-d1");
});

test("gap practice gives deeper questions first, lowest marks first, then the quick checks", () => {
  const queue = practiceQueue(bank, ["sqli-boundary"], results({ "w11-s3": { got: 3, outOf: 3, conf: 2 } }));
  assert.ok(queue.every(q => q.concepts.includes("sqli-boundary")));
  const firstCheck = queue.findIndex(q => q.kind === "diagnostic");
  assert.ok(queue.slice(firstCheck).every(q => q.kind === "diagnostic"));
  assert.equal(queue[firstCheck - 1].id, "w11-s3", "the question already answered well comes last of the deeper ones");
});

test("a mock paper has the requested mix, spread across topics, with a suggested time", () => {
  const chapters = bank.topics.map(t => t.chapter);
  const paper = buildMockPaper(bank, { chapters, shortCount: 5, scenarioCount: 2 }, seededRandom(7));
  const kinds = paper.questions.map(q => q.kind);
  assert.deepEqual(kinds, ["short", "short", "short", "short", "short", "scenario", "scenario"]);
  assert.equal(new Set(paper.questions.filter(q => q.kind === "short").map(q => q.chapter)).size, 5, "one short question from each topic");
  assert.equal(paper.marks, paper.questions.reduce((sum, q) => sum + q.marks, 0));
  assert.equal(paper.minutes, suggestedMinutes(paper.marks));
  const capped = buildMockPaper(bank, { chapters: [11], shortCount: 8, scenarioCount: 0 }, seededRandom(1));
  assert.equal(capped.questions.length, bank.questions.filter(q => q.kind === "short" && q.chapter === 11).length);
});

test("times round up to five minutes and the clock shows overtime", () => {
  assert.equal(suggestedMinutes(50), 60);
  assert.equal(suggestedMinutes(1), 5);
  assert.equal(formatClock(125), "02:05");
  assert.equal(formatClock(-61), "-01:01");
});

test("the teach-back prompt carries the question, answer, ticks, self-mark and instructions", () => {
  const record = { conf: 2, answers: { main: "It joins the surname into the SQL." }, ticks: { main: [0, 3] } };
  const prompt = teachBackPrompt(bank, short, record);
  assert.match(prompt, /Mark my answer strictly against the marking scheme/);
  assert.match(prompt, /follow-up "why" or "what if" questions/);
  assert.match(prompt, /Chapter 11, SQL injection/);
  assert.match(prompt, /Unsure \(2 of 3\)/);
  assert.match(prompt, /It joins the surname into the SQL\./);
  assert.equal((prompt.match(/<- I ticked this/g) ?? []).length, 2);
  assert.match(prompt, /My total self-mark: 2 \/ 6/);
  assert.match(prompt, /find_patients/, "the exhibit code is included");

  const onPaper = teachBackPrompt(bank, scenario, { conf: 3, answers: {}, ticks: {} });
  assert.match(onPaper, /Part \(c\)/);
  assert.match(onPaper, /I wrote this on paper/);
});

test("progress keeps drafts and the last mark, and counts each marking once", () => {
  const store = new Map();
  const storage = { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
  const progress = createWrittenProgress(storage);
  progress.saveAnswer("w11-s1", "main", "draft");
  progress.saveConfidence("w11-s1", 2);
  assert.deepEqual(progress.draft("w11-s1"), { answers: { main: "draft" }, conf: 2 });
  progress.saveMark("w11-s1", { got: 0, outOf: 6, conf: 2 }, { newAttempt: true });
  progress.saveMark("w11-s1", { got: 4, outOf: 6, conf: 2 });
  progress.clearDraft("w11-s1");

  const reloaded = createWrittenProgress(storage);
  assert.equal(reloaded.lastResult("w11-s1").got, 4);
  assert.equal(reloaded.timesMarked("w11-s1"), 1);
  assert.deepEqual(reloaded.draft("w11-s1"), { answers: {}, conf: null });
  assert.equal(reloaded.lastResult("w12-s1"), null);
});
