/**
 * Remembers written-exam work in this browser (localStorage), separately from the multiple-choice marks:
 *   draft  what you've typed and your confidence, saved as you go so nothing is lost when you leave
 *   last   your most recent self-mark: { got, outOf, conf, at }
 *   n      how many times you've marked the question
 * If storage is unavailable, progress simply lasts for the visit.
 */

const STORAGE_KEY = "cssp-exam-prep:written:v1";

export function createWrittenProgress(storage = browserStorage()) {
  const entries = load();

  function load() {
    try { return JSON.parse(storage.getItem(STORAGE_KEY) || "{}") || {}; } catch { return {}; }
  }

  function save() {
    try { storage.setItem(STORAGE_KEY, JSON.stringify(entries)); } catch { /* storage unavailable: keep in memory */ }
  }

  const entry = id => (entries[id] ||= { draft: { answers: {}, conf: null }, last: null, n: 0 });

  return {
    /** { answers: { key: text }, conf } for a question; empty if never started. */
    draft(id) {
      return entries[id]?.draft ?? { answers: {}, conf: null };
    },
    saveAnswer(id, key, text) {
      entry(id).draft.answers[key] = text;
      save();
    },
    saveConfidence(id, conf) {
      entry(id).draft.conf = conf;
      save();
    },
    clearDraft(id) {
      entry(id).draft = { answers: {}, conf: null };
      save();
    },
    /** Records a self-mark. Call with newAttempt the first time in a marking, so the count goes up once. */
    saveMark(id, { got, outOf, conf }, { newAttempt = false } = {}) {
      const e = entry(id);
      if (newAttempt) e.n += 1;
      e.last = { got, outOf, conf, at: Date.now() };
      save();
    },
    /** The last self-mark, or null if the question has never been marked here. */
    lastResult(id) {
      return entries[id]?.last ?? null;
    },
    timesMarked(id) {
      return entries[id]?.n ?? 0;
    }
  };
}

function browserStorage() {
  try { return globalThis.localStorage; } catch { return memoryStorage(); }
}

function memoryStorage() {
  const data = new Map();
  return { getItem: k => data.get(k) ?? null, setItem: (k, v) => data.set(k, v) };
}
