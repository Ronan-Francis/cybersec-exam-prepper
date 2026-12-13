/**
 * The shared app context handed to every mode: the data, lookups, the graph, saved history
 * (multiple-choice marks and written self-marks) and the page regions each mode draws into.
 * Written mode and Study share one written bank and one progress store, so a self-mark shows on the map at once.
 */

import { createGraph } from "../core/graph.js";
import { createAnswerHistory } from "../storage/answer-history.js";
import { indexWrittenBank } from "../core/written.js";
import { createWrittenProgress } from "../storage/written-progress.js";
import { $ } from "../ui/dom.js";

export function createAppContext({ chapters, concepts, questions, graph: graphData, written }) {
  return {
    chapters,
    concepts,
    questions,
    written,
    chapterById: new Map(chapters.map(c => [c.id, c])),
    conceptById: new Map(concepts.map(c => [c.id, c])),
    questionById: new Map(questions.map(q => [q.id, q])),
    graph: createGraph({ graphData, questions, concepts, chapters }),
    history: createAnswerHistory(),
    writtenBank: indexWrittenBank(written, { chapters, concepts }),
    writtenProgress: createWrittenProgress(),
    elements: {
      stage: $("#stage"),
      quizSide: $("#quizSide"),
      infiniteSide: $("#infiniteSide"),
      writtenSide: $("#writtenSide")
    }
  };
}
