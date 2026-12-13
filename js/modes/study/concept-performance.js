/**
 * How well the user has done on a concept, from both banks saved on this browser:
 *   mcq      the last mark on each multiple-choice question (any mode)
 *   written  the last self-mark on each written question, and whether you were overconfident
 * The two are stored apart. The concept's overall average is the mean of the two banks' averages, so
 * written work counts as much as multiple choice however many questions each bank has. With only one
 * bank answered, that bank's average is the overall average.
 */

import { conceptStatus } from "../../core/written.js";

const GOOD_FROM = 0.8;
const PART_FROM = 0.5;

/**
 * {
 *   mcq:     { total, answered, average },
 *   written: { total, answered, average, status, overconfident },
 *   answered, average (0..1 or null), band: "good" | "part" | "bad" | "none"
 * }
 */
export function conceptPerformance(app, conceptId) {
  const mcqIds = app.graph.questionsFor(conceptId);
  const scores = mcqIds.map(id => app.history.lastScore(id)).filter(score => score !== null);
  const mcq = { total: mcqIds.length, answered: scores.length, average: mean(scores) };

  const writtenStatus = conceptStatus(app.writtenBank, conceptId, id => app.writtenProgress.lastResult(id));
  const written = { ...writtenStatus, total: app.writtenBank.questionsFor(conceptId).length };

  const average = mean([mcq.average, written.average].filter(a => a !== null));
  let band = "none";
  if (average !== null) band = average >= GOOD_FROM ? "good" : average >= PART_FROM ? "part" : "bad";
  return { mcq, written, answered: mcq.answered + written.answered, average, band };
}

function mean(values) {
  return values.length ? values.reduce((sum, v) => sum + v, 0) / values.length : null;
}
