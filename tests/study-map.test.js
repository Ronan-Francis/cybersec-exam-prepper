/**
 * The Study map with written results: which chapters and concepts it shows, how the two banks combine
 * into a concept's colour, and the cross-mode links that open Written mode from a concept.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { loadData } from "./helpers.js";
import { createGraph } from "../js/core/graph.js";
import { indexWrittenBank } from "../js/core/written.js";
import { buildStudyMap } from "../js/modes/study/study-map-data.js";
import { layoutConceptMap } from "../js/modes/study/concept-map-layout.js";
import { conceptPerformance } from "../js/modes/study/concept-performance.js";
import { bindCrossModeLinks } from "../js/app/router.js";

const data = await loadData();

/** The parts of the app context the Study map reads, with saved marks given as plain objects. */
function makeApp({ mcq = {}, written = {} } = {}) {
  return {
    chapters: data.chapters,
    concepts: data.concepts,
    chapterById: new Map(data.chapters.map(c => [c.id, c])),
    conceptById: new Map(data.concepts.map(c => [c.id, c])),
    graph: createGraph({ graphData: data.graph, questions: data.questions, concepts: data.concepts, chapters: data.chapters }),
    history: { lastScore: id => mcq[id] ?? null },
    writtenBank: indexWrittenBank(data.written, data),
    writtenProgress: { lastResult: id => written[id] ?? null }
  };
}

test("the map shows every lecture chapter and concept, plus the written-only chapters and concepts", () => {
  const app = makeApp();
  const map = buildStudyMap(app);
  assert.deepEqual(map.chapters.map(c => c.id), [...Array(15)].map((_, i) => i + 1));
  const writtenOnly = app.writtenBank.topics.flatMap(t => t.concepts ?? []);
  assert.equal(map.concepts.length, data.concepts.length + writtenOnly.length);
  assert.equal(new Set(map.concepts.map(c => c.id)).size, map.concepts.length, "no concept appears twice");
  for (const c of map.concepts) assert.ok(map.chapterById.has(c.chapter), `${c.id}: its chapter isn't on the map`);
  for (const ch of map.chapters) assert.ok(ch.short, `chapter ${ch.id}: needs a short label for its hub`);
});

test("related concepts work for lecture and written-only concepts, strongest first", () => {
  const map = buildStudyMap(makeApp());
  for (const c of map.concepts) {
    const related = map.relatedConcepts(c.id, 5);
    related.forEach(([id]) => assert.ok(map.conceptById.has(id), `${c.id}: links to unknown ${id}`));
    related.slice(1).forEach(([, strength], i) => assert.ok(strength <= related[i][1], `${c.id}: not strongest first`));
  }
  assert.ok(map.relatedConcepts("sqli-separation").length > 0, "a written-only concept has related concepts");
});

test("the layout places every concept with no overlapping labels", () => {
  const map = buildStudyMap(makeApp());
  const layout = layoutConceptMap(map);
  assert.equal(layout.nodes.length, map.concepts.length);
  assert.equal(layout.hubs.length, 15);
  const boxes = [...layout.hubs, ...layout.nodes];
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
    const a = boxes[i], b = boxes[j];
    const overlap = Math.abs(a.x - b.x) < (a.w + b.w) / 2 - 0.5 && Math.abs(a.y - b.y) < (a.h + b.h) / 2 - 0.5;
    assert.ok(!overlap, `${a.id ?? a.chapter} overlaps ${b.id ?? b.chapter}`);
  }
});

test("a concept's colour combines the two banks, each counting equally", () => {
  const id = "cia";
  const blank = makeApp();
  const mcqIds = blank.graph.questionsFor(id);
  const writtenIds = blank.writtenBank.questionsFor(id).map(q => q.id);
  assert.ok(mcqIds.length >= 2 && writtenIds.length >= 1);

  const none = conceptPerformance(blank, id);
  assert.equal(none.band, "none");
  assert.equal(none.average, null);
  assert.equal(none.written.total, writtenIds.length);

  const mcqOnly = conceptPerformance(makeApp({ mcq: { [mcqIds[0]]: 1, [mcqIds[1]]: 0.5 } }), id);
  assert.equal(mcqOnly.average, 0.75);
  assert.equal(mcqOnly.band, "part");

  const writtenOnly = conceptPerformance(makeApp({ written: { [writtenIds[0]]: { got: 1, outOf: 4, conf: 1 } } }), id);
  assert.equal(writtenOnly.average, 0.25);
  assert.equal(writtenOnly.band, "bad");
  assert.equal(writtenOnly.written.status, "gap");

  const both = conceptPerformance(makeApp({
    mcq: { [mcqIds[0]]: 1, [mcqIds[1]]: 1 },
    written: { [writtenIds[0]]: { got: 3, outOf: 5, conf: 2 } }
  }), id);
  assert.equal(both.average, 0.8, "mean of 100% multiple choice and 60% written");
  assert.equal(both.band, "good");
  assert.equal(both.answered, 3);
});

test("overconfidence in written answers is reported on the concept", () => {
  const app = makeApp();
  const [first] = app.writtenBank.questionsFor("cia");
  const perf = conceptPerformance(makeApp({ written: { [first.id]: { got: 1, outOf: 4, conf: 3 } } }), "cia");
  assert.equal(perf.written.overconfident, true);
});

test("a written-only concept is coloured by its written marks alone", () => {
  const app = makeApp();
  const [first] = app.writtenBank.questionsFor("sqli-separation");
  const perf = conceptPerformance(makeApp({ written: { [first.id]: { got: 4, outOf: 4, conf: 3 } } }), "sqli-separation");
  assert.equal(perf.mcq.total, 0);
  assert.equal(perf.average, 1);
  assert.equal(perf.band, "good");
});

test("concept links open written practice or a written question", () => {
  let handler = null;
  const doc = { addEventListener: (type, fn) => { handler = fn; } };
  const calls = [];
  bindCrossModeLinks({ go: (name, params) => calls.push([name, params]) }, doc);
  const click = dataset => handler({ target: { closest: () => ({ dataset }) } });
  click({ writtenPractise: "cia" });
  click({ writtenQuestion: "w1-d1" });
  click({ practise: "cia" });
  click({ study: "" });
  assert.deepEqual(calls, [
    ["written", { practise: "cia" }],
    ["written", { question: "w1-d1" }],
    ["infinite", { focus: "cia" }],
    ["study", { concept: null }]
  ]);
});
