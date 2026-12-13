/**
 * What the Study map shows: the lecture chapters and concepts, plus the chapters and concepts that only the
 * written bank covers (chapters 11 to 15), so every concept you can be marked on has a place on the map.
 * No DOM here, so tests can build it.
 */

export function buildStudyMap(app) {
  const bank = app.writtenBank;
  const writtenOnly = bank.topics.filter(topic => !app.chapterById.has(topic.chapter));
  const chapters = [...app.chapters, ...writtenOnly.map(t => ({ id: t.chapter, name: t.name, short: t.short ?? t.name }))];
  const extraConcepts = bank.topics.flatMap(t => (t.concepts ?? []).map(c => ({ ...c, chapter: t.chapter })));
  const concepts = [...app.concepts, ...extraConcepts];
  const writtenLinks = writtenConceptLinks(bank, extraConcepts.map(c => c.id));
  return {
    chapters,
    concepts,
    chapterById: new Map(chapters.map(c => [c.id, c])),
    conceptById: new Map(concepts.map(c => [c.id, c])),
    /** The concepts most closely linked to this one, strongest first: [[conceptId, strength], ...]. */
    relatedConcepts: (conceptId, limit = 5) => app.conceptById.has(conceptId)
      ? app.graph.relatedConcepts(conceptId, limit)
      : (writtenLinks.get(conceptId) ?? []).slice(0, limit)
  };
}

/**
 * Links for concepts that have no multiple-choice questions, from the written questions they share:
 * the share of the rarer concept's questions that also carry the other one (1 = always together).
 */
export function writtenConceptLinks(bank, conceptIds) {
  const links = new Map();
  for (const id of conceptIds) {
    const own = bank.questionsFor(id);
    const counts = new Map();
    for (const q of own) for (const other of q.concepts) if (other !== id) counts.set(other, (counts.get(other) ?? 0) + 1);
    const related = [...counts].map(([other, shared]) => [other, shared / Math.min(own.length, bank.questionsFor(other).length)]);
    links.set(id, related.sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])));
  }
  return links;
}
