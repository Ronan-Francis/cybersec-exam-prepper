/**
 * The panel beside the concept map: an overview when nothing is selected, or a concept's details.
 * A concept shows its multiple-choice and written results separately, then its questions from both banks.
 */

import { escapeHtml } from "../../core/text.js";
import { KIND_LABELS } from "../../core/written.js";
import { conceptPerformance } from "./concept-performance.js";
import { renderStudyCard } from "./study-card.js";

const WEAKEST_SHOWN = 6;
const RELATED_SHOWN = 5;
const STATUS_LABELS = { gap: "Gap", shaky: "Shaky", secure: "Secure" };
const pct = fraction => `${Math.round(fraction * 100)}%`;

export function renderOverviewPanel(app, map) {
  const weakest = map.concepts
    .map(concept => ({ concept, performance: conceptPerformance(app, concept.id) }))
    .filter(entry => entry.performance.average !== null)
    .sort((a, b) => a.performance.average - b.performance.average)
    .slice(0, WEAKEST_SHOWN);
  return `
    <h2>Reading the map</h2>
    <p>Each dot is a concept, grouped by chapter. Its colour combines your multiple-choice marks and your written self-marks, counting each equally. A dashed ring means you said you were sure of a written answer and scored under 60%. Dashed lines join related concepts from different chapters.</p>
    <p>Chapters 11 to 15 only have written questions so far.</p>
    <h3>Your weakest concepts</h3>
    ${weakest.length
      ? `<ul class="weak">${weakest.map(({ concept, performance }) => `<li><button type="button" class="linkbtn" data-open-concept="${concept.id}">${escapeHtml(concept.name)}</button><span>${pct(performance.average)}</span></li>`).join("")}</ul>`
      : `<p class="muted">Answer some questions first. The concepts you find hardest will be listed here.</p>`}
    <p class="copyrow"><button type="button" class="linkbtn" data-act="copy-graph">Copy the question graph as JSON</button><span id="copyMsg" class="muted" role="status"></span></p>`;
}

export function renderConceptPanel(app, map, conceptId) {
  const concept = map.conceptById.get(conceptId);
  const performance = conceptPerformance(app, conceptId);
  const { mcq, written } = performance;
  const mcqQuestions = app.graph.questionsFor(conceptId).map(id => app.questionById.get(id));
  const writtenQuestions = app.writtenBank.questionsFor(conceptId);
  return `
    <div><button type="button" class="linkbtn" data-act="overview">Back to all concepts</button></div>
    <p class="small muted">Chapter ${concept.chapter}: ${escapeHtml(map.chapterById.get(concept.chapter).name)}</p>
    <h2>${escapeHtml(concept.name)}</h2>
    <ul class="results small">
      ${performance.average === null ? "" : `<li class="${performance.band}-text"><strong>Overall: ${pct(performance.average)}</strong></li>`}
      ${mcq.total ? `<li>${mcqProgress(mcq)}</li>` : ""}
      ${written.total ? `<li>${writtenProgress(written)}</li>` : ""}
    </ul>
    <p>${escapeHtml(concept.summary)}</p>
    <div class="panel-actions">
      ${mcq.total ? `<button type="button" class="btn primary" data-practise="${conceptId}">Practise multiple choice</button>` : ""}
      ${written.total ? `<button type="button" class="btn${mcq.total ? "" : " primary"}" data-written-practise="${conceptId}">Practise written answers</button>` : ""}
    </div>
    <h3>Related concepts</h3>
    <ul class="links">${map.relatedConcepts(conceptId, RELATED_SHOWN).map(([id]) => `<li><button type="button" class="linkbtn" data-open-concept="${id}">${escapeHtml(map.conceptById.get(id).name)}</button></li>`).join("")}</ul>
    ${writtenQuestions.length ? `<h3>Written questions (${writtenQuestions.length})</h3>
    <ul class="wlist">${writtenQuestions.map(q => writtenItem(app, q)).join("")}</ul>` : ""}
    ${mcqQuestions.length ? `<h3>Multiple-choice questions (${mcqQuestions.length})</h3>
    ${mcqQuestions.map(q => renderStudyCard(app, q)).join("")}` : ""}`;
}

function mcqProgress(mcq) {
  if (!mcq.answered) return `Multiple choice: ${mcq.total} questions, none answered yet`;
  return `Multiple choice: <span class="${band(mcq.average)}-text">${pct(mcq.average)}</span> across ${mcq.answered} of ${mcq.total} questions answered`;
}

function writtenProgress(written) {
  if (!written.answered) return `Written: ${written.total} questions, none marked yet`;
  const overconfident = written.overconfident ? `. <span class="bad-text">Overconfident:</span> you said you were sure and scored under 60%` : "";
  return `Written: <span class="${band(written.average)}-text">${STATUS_LABELS[written.status]}, ${pct(written.average)}</span> across ${written.answered} of ${written.total} questions marked${overconfident}`;
}

/** The colour class for a fraction, on the same thresholds as the map. */
function band(fraction) {
  return fraction >= 0.8 ? "good" : fraction >= 0.5 ? "part" : "bad";
}

/** One written question: its kind, marks, opening words and last self-mark, with a link to answer it. */
function writtenItem(app, question) {
  const last = app.writtenProgress.lastResult(question.id);
  const text = question.kind === "scenario" ? question.title : question.prompt;
  const result = last ? `, <span class="${band(last.got / last.outOf)}-text">${last.got}/${last.outOf} last time</span>` : "";
  return `<li>
      <p class="small muted">${KIND_LABELS[question.kind]}, ${question.marks} marks${result}</p>
      <p>${escapeHtml(text)}</p>
      <button type="button" class="linkbtn" data-written-question="${question.id}">Answer it in Written mode</button>
    </li>`;
}
