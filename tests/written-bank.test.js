/**
 * Checks the written-exam bank (data/written/): structure, marks, concepts and slide citations.
 * Marking schemes may offer more marks than a question is worth: a score is capped at the question's marks.
 * Points flagged extraCredit are bonus depth and don't count towards reaching the marks.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { readJsonFromDisk } from "../tools/read-json.js";

const LAST_SLIDE = 202;
const KINDS = new Set(["diagnostic", "short", "scenario"]);
const TOOLS = new Set(["code-fix", "read-output", "choose-tool", "write-yara"]);

const files = await readJsonFromDisk("data/written/index.json");
const topics = await Promise.all(files.map(f => readJsonFromDisk("data/" + f)));
const sharedConcepts = await readJsonFromDisk("data/concepts.json");
const questions = topics.flatMap(t => t.questions.map(q => ({ ...q, chapter: t.chapter })));

function checkScheme(owner, scheme, marks) {
  assert.ok(Array.isArray(scheme) && scheme.length > 0, `${owner}: needs a marking scheme`);
  for (const p of scheme) {
    assert.ok(p.point && Number.isInteger(p.marks) && p.marks > 0, `${owner}: each point needs text and whole marks`);
    assert.match(p.source ?? "", /^(slides pp?\.\s?\d|notes)/, `${owner}: point "${p.point}" has no source`);
    for (const page of (p.source.match(/\d+/g) ?? []).map(Number)) {
      assert.ok(page >= 1 && page <= LAST_SLIDE, `${owner}: slide page ${page} doesn't exist`);
    }
  }
  const core = scheme.filter(p => !p.extraCredit).reduce((sum, p) => sum + p.marks, 0);
  assert.ok(core >= marks, `${owner}: scheme offers ${core} core marks for a ${marks}-mark question`);
}

test("each topic file has a unique chapter and well-formed concepts", () => {
  const chapters = topics.map(t => t.chapter);
  assert.equal(new Set(chapters).size, chapters.length, "duplicate chapters");
  const ids = [...sharedConcepts.map(c => c.id), ...topics.flatMap(t => (t.concepts ?? []).map(c => c.id))];
  assert.equal(new Set(ids).size, ids.length, "a written concept id clashes with another concept");
  for (const t of topics) for (const c of t.concepts ?? []) assert.ok(c.name && c.summary, `${c.id}: needs a name and summary`);
});

test("every question has a unique id, a known kind and tool, and 1 to 4 known concepts", () => {
  const ids = questions.map(q => q.id);
  assert.equal(new Set(ids).size, ids.length, "duplicate question ids");
  for (const q of questions) {
    const topic = topics.find(t => t.chapter === q.chapter);
    const known = new Set([...sharedConcepts.map(c => c.id), ...(topic.concepts ?? []).map(c => c.id)]);
    assert.ok(q.id.startsWith(`w${q.chapter}-`), `${q.id}: id should start w${q.chapter}-`);
    assert.ok(KINDS.has(q.kind), `${q.id}: unknown kind ${q.kind}`);
    if (q.tool) assert.ok(TOOLS.has(q.tool), `${q.id}: unknown tool ${q.tool}`);
    assert.ok(q.concepts.length >= 1 && q.concepts.length <= 4, `${q.id}: has ${q.concepts.length} concepts`);
    q.concepts.forEach(c => assert.ok(known.has(c), `${q.id}: unknown concept ${c}`));
    assert.ok(Array.isArray(q.mistakes) && q.mistakes.length > 0, `${q.id}: list at least one common mistake`);
  }
});

test("diagnostic and short questions have a prompt, a model answer and enough marks in the scheme", () => {
  for (const q of questions.filter(q => q.kind !== "scenario")) {
    assert.ok(q.prompt && q.modelAnswer, `${q.id}: needs a prompt and a model answer`);
    const [lo, hi] = q.kind === "diagnostic" ? [2, 5] : [3, 8];
    assert.ok(q.marks >= lo && q.marks <= hi, `${q.id}: ${q.kind} worth ${q.marks} marks`);
    checkScheme(q.id, q.scheme, q.marks);
  }
});

test("scenario questions have a case, lettered parts whose marks add up, and 15 to 25 marks", () => {
  for (const q of questions.filter(q => q.kind === "scenario")) {
    assert.ok(q.title && q.case && q.parts?.length >= 2, `${q.id}: needs a title, a case and parts`);
    assert.ok(q.marks >= 15 && q.marks <= 25, `${q.id}: worth ${q.marks} marks`);
    assert.equal(q.parts.reduce((sum, p) => sum + p.marks, 0), q.marks, `${q.id}: part marks don't add up`);
    q.parts.forEach((p, i) => {
      assert.equal(p.label, "abcdefgh"[i], `${q.id}: parts should be lettered in order`);
      assert.ok(p.prompt && p.modelAnswer, `${q.id}(${p.label}): needs a prompt and a model answer`);
      checkScheme(`${q.id}(${p.label})`, p.scheme, p.marks);
    });
  }
});

test("every new concept has a diagnostic prompt and is used by a deeper question", () => {
  for (const t of topics) for (const c of t.concepts ?? []) {
    const using = questions.filter(q => q.concepts.includes(c.id));
    assert.ok(using.some(q => q.kind === "diagnostic"), `${c.id}: no diagnostic`);
    assert.ok(using.some(q => q.kind !== "diagnostic"), `${c.id}: no short or scenario question`);
  }
});

test("every lecture concept has a written diagnostic and a deeper question", () => {
  for (const c of sharedConcepts) {
    const using = questions.filter(q => q.concepts.includes(c.id));
    assert.ok(using.some(q => q.kind === "diagnostic"), `${c.id}: no written diagnostic`);
    assert.ok(using.some(q => q.kind !== "diagnostic"), `${c.id}: no written short or scenario question`);
  }
});

test("questions stay clear of internals the lecturer treats as awareness only", () => {
  // Fine file-system, device-history and Argon2 parameter details are on the slides but not examined.
  const tooFine = /\$STANDARD_INFORMATION|\$FILE_NAME|\$LogFile|\bVCN\b|\bLCN\b|USBSTOR|Argon2i\b|Argon2d\b|__Host-|\bDCT\b|spread spectrum|\b[mtp]=\d/;
  for (const q of questions) {
    const text = JSON.stringify(q);
    assert.doesNotMatch(text, tooFine, `${q.id}: mentions a detail outside the exam's depth`);
  }
});
