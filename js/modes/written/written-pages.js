/**
 * The HTML for each page of Written mode: the overview, a question, the mock-paper setup and paper,
 * the summary at the end of a run, the question browser and the side block.
 * Every function takes the context { bank, progress } and returns a string.
 */

import { escapeHtml, formatInline, plural } from "../../core/text.js";
import { CONFIDENCE, KIND_LABELS, TOOL_LABELS, sectionsOf, sectionScore, questionScore, conceptStatus, gapConcepts, sweepQueue } from "../../core/written.js";

const STATUS_LABELS = { unchecked: "Not checked", gap: "Gap", shaky: "Shaky", secure: "Secure" };
const STATUS_BANDS = { gap: "bad", shaky: "part", secure: "good" };

const percent = (got, outOf) => `${Math.round((got / outOf) * 100)}%`;
const band = fraction => (fraction >= 0.8 ? "good" : fraction >= 0.5 ? "part" : "bad");

/* ---------- Overview ---------- */

export function renderHome(ctx, missingChapters) {
  const { bank, progress } = ctx;
  const last = id => progress.lastResult(id);
  const diagnostics = bank.questions.filter(q => q.kind === "diagnostic");
  const checked = diagnostics.length - sweepQueue(bank, last).length;
  const gaps = gapConcepts(bank, last);
  const sweepLabel = checked === 0 ? "Start the sweep" : checked < diagnostics.length ? "Continue the sweep" : "Sweep again";
  return `
    <div class="page wr-home">
      <h2>Written exam practice</h2>
      <p class="wr-lead">The written exam is a pen-and-paper paper. Use this tab to find what you don't know yet, then teach it back until you can explain it.</p>
      <ol class="wr-steps">
        <li><strong>Quick-check sweep.</strong> One short question per concept. Say how sure you are, write your answer, then tick the marking points you covered.</li>
        <li><strong>Practise your gaps.</strong> Longer short-answer and scenario questions on the concepts you scored lowest on, or were sure about and got wrong.</li>
        <li><strong>Teach it back.</strong> Every question can copy a prompt for Claude. Claude marks your answer against the scheme, then asks follow-up questions on what you missed.</li>
        <li><strong>Mock paper.</strong> A timed paper you write on real paper, then mark question by question.</li>
      </ol>
      <p class="small muted">This bank has ${plural(bank.questions.length, "question")} on ${bank.topics.map(t => `${escapeHtml(t.name)} (ch. ${t.chapter})`).join(", ")}.${missingChapters.length ? ` Written questions for chapters ${missingChapters[0]}–${missingChapters[missingChapters.length - 1]} aren't in yet: use Quiz mode for those.` : ""}</p>
      <div class="wr-cards">
        <section class="block wr-card">
          <h3>1. Quick-check sweep</h3>
          <p>${checked} of ${diagnostics.length} concepts checked.</p>
          <button type="button" class="btn primary" data-act="sweep">${sweepLabel}</button>
        </section>
        <section class="block wr-card">
          <h3>2. Practise your gaps</h3>
          <p>${gaps.length ? `${plural(gaps.length, "concept")} need${gaps.length === 1 ? "s" : ""} work.` : checked ? "No gaps found so far." : "Do the sweep first to find your gaps."}</p>
          <button type="button" class="btn${gaps.length ? " primary" : ""}" data-act="gaps"${gaps.length ? "" : " disabled"}>Practise my gaps</button>
        </section>
        <section class="block wr-card">
          <h3>3. Mock paper</h3>
          <p>A timed paper of short and scenario questions.</p>
          <button type="button" class="btn" data-act="mock-setup">Set up a mock paper</button>
        </section>
        <section class="block wr-card">
          <h3>Browse questions</h3>
          <p>Pick any question, topic by topic.</p>
          <button type="button" class="btn" data-act="browse">Browse</button>
        </section>
      </div>
      <h3>Your concepts</h3>
      <p class="small muted">Gap: below 50%. Shaky: 50 to 79%. Secure: 80% or more. <em>Overconfident</em>: you said you were sure and scored under 60%.</p>
      ${bank.topics.map(topic => renderConceptTable(ctx, topic)).join("")}
    </div>`;
}

function renderConceptTable(ctx, topic) {
  const { bank, progress } = ctx;
  const ids = bank.conceptIds.filter(id => bank.conceptById.get(id).chapter === topic.chapter);
  const rows = ids.map(id => {
    const concept = bank.conceptById.get(id);
    const status = conceptStatus(bank, id, qid => progress.lastResult(qid));
    const score = status.average === null ? "–" : `${Math.round(status.average * 100)}%`;
    return `<tr>
      <td><span class="wr-cname">${escapeHtml(concept.name)}</span><details class="wr-sum"><summary>Summary</summary><p>${escapeHtml(concept.summary)}</p></details></td>
      <td><span class="wr-badge ${STATUS_BANDS[status.status] ?? "none"}">${STATUS_LABELS[status.status]}</span>${status.overconfident ? ' <span class="wr-badge over">Overconfident</span>' : ""}</td>
      <td class="num">${score}</td>
      <td><button type="button" class="linkbtn" data-practise-written="${id}">Practise</button></td>
    </tr>`;
  });
  return `
    <div class="tablewrap">
      <table class="generaltable wr-concepts">
        <caption>Chapter ${topic.chapter}: ${escapeHtml(topic.name)} <span class="muted">(slides ${escapeHtml(topic.slides)})</span></caption>
        <thead><tr><th scope="col">Concept</th><th scope="col">Status</th><th scope="col">Score</th><th scope="col"><span class="visually-hidden">Action</span></th></tr></thead>
        <tbody>${rows.join("")}</tbody>
      </table>
    </div>`;
}

/* ---------- A question ---------- */

/**
 * run: { title, ids, index, marking: { [id]: { conf, answers, ticks } } }
 * A question is open (you can type and choose your confidence) until you reveal the scheme; then your answer
 * is locked and you tick the points you covered.
 */
export function renderQuestionPage(ctx, run) {
  const { bank, progress } = ctx;
  const question = bank.questionById.get(run.ids[run.index]);
  const marking = run.marking[question.id];
  const draft = marking ?? progress.draft(question.id);
  const last = progress.lastResult(question.id);
  const isLast = run.index === run.ids.length - 1;
  const meta = [
    `Chapter ${question.chapter}: ${escapeHtml(bank.chapterName.get(question.chapter))}`,
    KIND_LABELS[question.kind],
    plural(question.marks, "mark"),
    question.tool ? TOOL_LABELS[question.tool] : ""
  ].filter(Boolean).join(" · ");

  return `
    <div class="page wr-q">
      <p class="small muted wr-runline">${escapeHtml(run.title)} · Question ${run.index + 1} of ${run.ids.length}</p>
      <article class="wq" aria-labelledby="wqHead">
        <p class="small muted">${meta}</p>
        <p class="small muted">Concepts: ${question.concepts.map(id => escapeHtml(bank.conceptById.get(id)?.name ?? id)).join("; ")}${last && !marking ? ` · Last time: <span class="${band(last.got / last.outOf)}-text">${last.got} / ${last.outOf}</span>` : ""}</p>
        <div class="formulation">
          ${renderQuestionBody(question, "wqHead")}
        </div>
        ${renderConfidence(draft.conf, Boolean(marking))}
        ${sectionsOf(question).map(section => renderSection(question, section, draft, marking)).join("")}
        ${marking ? renderMarkingFooter(ctx, question, marking) : ""}
      </article>
      <div class="qactions">
        <button type="button" class="btn" data-act="prev"${run.index === 0 ? " disabled" : ""}>Previous</button>
        ${marking ? "" : `<button type="button" class="btn primary" data-act="reveal"${draft.conf ? "" : " disabled"}>Reveal the marking scheme</button>
        <span class="small muted" id="revealHint">${draft.conf ? "Your answer locks when you reveal." : "Choose how sure you are first."}</span>`}
        <span class="spacer"></span>
        <button type="button" class="btn${marking ? " primary" : ""}" data-act="next">${isLast ? "Finish" : "Next question"}</button>
      </div>
    </div>`;
}

/** The question text: scenario title and case, exhibit, then the prompt for short questions. */
export function renderQuestionBody(question, headingId = "") {
  const id = headingId ? ` id="${headingId}"` : "";
  const parts = [];
  if (question.kind === "scenario") {
    parts.push(`<h3${id}>${escapeHtml(question.title)}</h3>`, renderCase(question.case));
  }
  if (question.exhibit) parts.push(renderCodeBlock(question.exhibit));
  if (question.kind !== "scenario") parts.push(`<div class="qtext"${id}>${formatInline(question.prompt)}</div>`);
  return parts.join("");
}

/** Case text: blank lines separate paragraphs, and a paragraph of "• " lines becomes a list. */
function renderCase(text) {
  return text.split(/\n\s*\n/).map(block => {
    const lines = block.split("\n");
    if (lines.every(line => line.startsWith("• "))) return `<ul class="wr-case-list">${lines.map(line => `<li>${formatInline(line.slice(2))}</li>`).join("")}</ul>`;
    return `<p class="qtext">${lines.map(formatInline).join("<br>")}</p>`;
  }).join("");
}

function renderCodeBlock({ caption, lines }) {
  return `<figure class="wr-exhibit"><figcaption class="small">${escapeHtml(caption)}</figcaption>
    <div class="codewrap"><pre class="codeblock"><code>${escapeHtml(lines.join("\n"))}</code></pre></div></figure>`;
}

function renderConfidence(conf, locked) {
  return `
    <fieldset class="wr-conf">
      <legend>Before you answer: how sure are you that you'd get full marks?</legend>
      <div class="wr-conf-opts">
        ${Object.entries(CONFIDENCE).map(([value, label]) => `
          <label class="pick"><input type="radio" name="wrConf" value="${value}"${Number(value) === conf ? " checked" : ""}${locked ? " disabled" : ""}><span>${label}</span></label>`).join("")}
      </div>
    </fieldset>`;
}

function renderSection(question, section, draft, marking) {
  const heading = section.label
    ? `<h4 class="wr-part-head"><span class="wr-part-label">(${section.label})</span> ${formatInline(section.prompt)} <span class="muted">[${plural(section.marks, "mark")}]</span></h4>`
    : `<h4 class="wr-part-head small">Your answer <span class="muted">[${plural(section.marks, "mark")}]</span></h4>`;
  const text = draft.answers?.[section.key] ?? "";
  const answer = marking
    ? (text.trim() ? `<div class="wr-locked">${escapeHtml(text)}</div>` : `<p class="small muted">No typed answer: mark what you wrote on paper.</p>`)
    : `<textarea class="wr-answer" data-answer="${section.key}" rows="${question.kind === "diagnostic" ? 4 : 7}" placeholder="Type your answer, or write it on paper and leave this blank." aria-label="Your answer${section.label ? ` to part (${section.label})` : ""}">${escapeHtml(text)}</textarea>`;
  return `
    <section class="wr-part">
      ${heading}
      ${answer}
      ${marking ? renderScheme(section, marking.ticks[section.key] ?? []) : ""}
    </section>`;
}

function renderScheme(section, ticked) {
  const tickedSet = new Set(ticked);
  return `
    <div class="outcome wr-scheme">
      <p class="wr-scheme-head"><strong>Marking scheme</strong> <span class="small">Tick each point your answer covers.</span>
        <span class="wr-sec-score" data-sec-score="${section.key}">${sectionScore(section, ticked)} / ${section.marks}</span></p>
      <ul class="wr-points">
        ${section.scheme.map((point, index) => `
          <li><label>
            <input type="checkbox" data-tick="${section.key}" value="${index}"${tickedSet.has(index) ? " checked" : ""}>
            <span class="wr-pt">${formatInline(point.point)}${point.extraCredit ? ' <span class="wr-badge extra">Extra credit</span>' : ""}</span>
            <span class="wr-pt-meta small">${plural(point.marks, "mark")} · ${escapeHtml(point.source)}</span>
          </label></li>`).join("")}
      </ul>
      <details class="wr-model"><summary>Model answer</summary>
        <p>${formatInline(section.modelAnswer)}</p>
        ${section.modelCode ? renderCodeBlock(section.modelCode) : ""}
      </details>
    </div>`;
}

function renderMarkingFooter(ctx, question, marking) {
  const { got, outOf } = questionScore(question, marking.ticks);
  return `
    ${question.note ? `<p class="small muted">${escapeHtml(question.note)}</p>` : ""}
    ${question.mistakes?.length ? `<div class="wr-mistakes"><h4>Common mistakes</h4><ul>${question.mistakes.map(m => `<li>${formatInline(m)}</li>`).join("")}</ul></div>` : ""}
    <div class="wr-total">
      <p>Your mark: <strong id="wrTotal" class="${band(got / outOf)}-text">${got} / ${outOf}</strong> <span class="small muted">Saved as you tick.</span></p>
      <div class="wr-teach">
        <button type="button" class="btn" data-act="teach">Copy the teach-back prompt</button>
        <span class="small muted" id="teachMsg" role="status"></span>
      </div>
      <details class="wr-prompt-box"><summary>What is teach-back?</summary>
        <p class="small">Paste the prompt into Claude. It marks your answer against this scheme, tells you what you missed, then asks you follow-up questions until you can explain the gaps in your own words. If you wrote on paper, paste or type your answer when Claude asks for it. If the copy button doesn't work, select the text below.</p>
        <textarea class="wr-prompt" id="teachPrompt" readonly rows="8" aria-label="Teach-back prompt"></textarea>
      </details>
    </div>`;
}

/* ---------- End of a run ---------- */

export function renderRunSummary(ctx, run) {
  const { bank, progress } = ctx;
  const rows = run.ids.map((id, i) => {
    const q = bank.questionById.get(id);
    const marking = run.marking[id];
    const score = marking ? questionScore(q, marking.ticks) : null;
    const label = q.kind === "scenario" ? q.title : q.prompt;
    return {
      q, score, html: `<tr>
        <td class="num">${i + 1}</td>
        <td><button type="button" class="linkbtn" data-goto="${i}">${escapeHtml(label.length > 90 ? `${label.slice(0, 88)}…` : label)}</button><div class="small muted">${KIND_LABELS[q.kind]}, ch. ${q.chapter}</div></td>
        <td>${marking?.conf ? CONFIDENCE[marking.conf] : "–"}</td>
        <td class="num">${score ? `<span class="${band(score.got / score.outOf)}-text">${score.got} / ${score.outOf}</span>` : '<span class="muted">Not marked</span>'}</td>
      </tr>`
    };
  });
  const marked = rows.filter(r => r.score);
  const got = marked.reduce((sum, r) => sum + r.score.got, 0);
  const outOf = marked.reduce((sum, r) => sum + r.score.outOf, 0);
  const paperMarks = rows.reduce((sum, r) => sum + r.q.marks, 0);
  const touched = [...new Set(run.ids.flatMap(id => bank.questionById.get(id).concepts))];
  const statuses = touched.map(id => ({ id, ...conceptStatus(bank, id, qid => progress.lastResult(qid)) }));
  const weak = statuses.filter(s => s.status === "gap" || s.status === "shaky" || s.overconfident);
  const total = run.kind === "mock"
    ? `<p class="wr-bigscore">${got} / ${paperMarks} <span class="muted">(${percent(got, paperMarks)})</span></p>${marked.length < rows.length ? `<p class="small muted">${plural(rows.length - marked.length, "question")} not marked count as zero.</p>` : ""}`
    : marked.length ? `<p class="wr-bigscore">${got} / ${outOf} <span class="muted">(${percent(got, outOf)}) on ${plural(marked.length, "marked question")}</span></p>` : `<p class="muted">You didn't mark any questions in this run.</p>`;

  return `
    <div class="page wr-summary">
      <h2>${run.kind === "mock" ? "Mock paper results" : `${escapeHtml(run.title)}: finished`}</h2>
      ${total}
      <div class="tablewrap"><table class="generaltable">
        <thead><tr><th scope="col">#</th><th scope="col">Question</th><th scope="col">Confidence</th><th scope="col">Mark</th></tr></thead>
        <tbody>${rows.map(r => r.html).join("")}</tbody>
      </table></div>
      <h3>What to work on</h3>
      ${weak.length
        ? `<ul class="wr-weak">${weak.map(s => `<li><button type="button" class="linkbtn" data-practise-written="${s.id}">${escapeHtml(bank.conceptById.get(s.id).name)}</button>
            <span class="wr-badge ${STATUS_BANDS[s.status] ?? "none"}">${STATUS_LABELS[s.status]}</span>${s.overconfident ? ' <span class="wr-badge over">Overconfident</span>' : ""}</li>`).join("")}</ul>`
        : `<p>Nothing flagged from these questions.</p>`}
      <div class="qactions">
        <button type="button" class="btn" data-act="home">Back to the overview</button>
        ${weak.length ? `<button type="button" class="btn primary" data-act="practise-these" data-concepts="${weak.map(s => s.id).join(" ")}">Practise these concepts</button>` : ""}
      </div>
    </div>`;
}

/* ---------- Browse ---------- */

export function renderBrowse(ctx) {
  const { bank, progress } = ctx;
  return `
    <div class="page wr-browse">
      <div class="qactions"><button type="button" class="linkbtn" data-act="home">Back to the overview</button></div>
      <h2>Browse questions</h2>
      ${bank.topics.map(topic => {
        const questions = bank.questions.filter(q => q.chapter === topic.chapter);
        return `<section class="wr-topic">
          <h3>Chapter ${topic.chapter}: ${escapeHtml(topic.name)}</h3>
          <ul class="wr-qlist">${questions.map((q, i) => {
            const last = progress.lastResult(q.id);
            const label = q.kind === "scenario" ? q.title : q.prompt;
            return `<li>
              <span class="wr-badge kind">${KIND_LABELS[q.kind]}</span>
              <button type="button" class="linkbtn" data-browse="${topic.chapter}:${i}">${escapeHtml(label.length > 110 ? `${label.slice(0, 108)}…` : label)}</button>
              <span class="small muted">${plural(q.marks, "mark")}${last ? ` · last <span class="${band(last.got / last.outOf)}-text">${last.got}/${last.outOf}</span>` : ""}</span>
            </li>`;
          }).join("")}</ul>
        </section>`;
      }).join("")}
    </div>`;
}

/* ---------- Mock paper ---------- */

export function renderMockSetup(ctx, settings, estimate) {
  const { bank } = ctx;
  const options = (max, selected) => Array.from({ length: max + 1 }, (_, n) => `<option value="${n}"${n === selected ? " selected" : ""}>${n}</option>`).join("");
  return `
    <div class="page wr-mock-setup">
      <div class="qactions"><button type="button" class="linkbtn" data-act="home">Back to the overview</button></div>
      <h2>Set up a mock paper</h2>
      <p>The real paper's format isn't known yet, so choose a mix. Write your answers on real paper with the timer running, then mark each question against its scheme.</p>
      <form id="mockForm" class="block wr-mock-form" novalidate>
        <fieldset>
          <legend>Topics</legend>
          ${bank.topics.map(t => `<label class="pick"><input type="checkbox" name="ch" value="${t.chapter}"${settings.chapters.includes(t.chapter) ? " checked" : ""}><span>Chapter ${t.chapter}: ${escapeHtml(t.name)}</span></label>`).join("")}
        </fieldset>
        <div class="wr-mock-row">
          <div class="field"><label for="mockShort">Short-answer questions</label><select id="mockShort" name="short">${options(8, settings.shortCount)}</select></div>
          <div class="field"><label for="mockScenario">Scenario questions</label><select id="mockScenario" name="scenario">${options(5, settings.scenarioCount)}</select></div>
          <div class="field"><label for="mockMinutes">Time (minutes)</label><input type="number" id="mockMinutes" name="minutes" min="5" max="240" step="5" value="${settings.minutes}"></div>
        </div>
        <p class="poolinfo" id="mockEstimate" aria-live="polite">${estimate}</p>
        <div><button type="submit" class="btn primary">Start the paper</button></div>
      </form>
    </div>`;
}

export function renderMockPaper(ctx, mock) {
  const { bank } = ctx;
  return `
    <div class="page wr-paper">
      <div class="wr-paperbar">
        <h2>Mock paper</h2>
        <p class="wr-clock" id="mockClock" role="timer" aria-label="Time remaining">--:--</p>
        <div class="qactions">
          <button type="button" class="btn" data-act="print">Print</button>
          <button type="button" class="btn primary" data-act="mock-finish">I've finished: mark my paper</button>
        </div>
      </div>
      <p>Answer all questions. Total ${plural(mock.marks, "mark")}; time ${mock.minutes} minutes. Write on paper, and allow about 1.2 minutes a mark.</p>
      <ol class="wr-paperlist">
        ${mock.ids.map((id, i) => {
          const q = bank.questionById.get(id);
          return `<li class="wr-paperq">
            <h3>Question ${i + 1} <span class="muted">[${plural(q.marks, "mark")}]</span></h3>
            <p class="small muted">Chapter ${q.chapter}: ${escapeHtml(bank.chapterName.get(q.chapter))}</p>
            ${renderQuestionBody(q)}
            ${q.kind === "scenario" ? `<ol class="wr-paperparts">${q.parts.map(p => `<li><span class="wr-part-label">(${p.label})</span> ${formatInline(p.prompt)} <span class="muted">[${plural(p.marks, "mark")}]</span></li>`).join("")}</ol>` : ""}
          </li>`;
        }).join("")}
      </ol>
    </div>`;
}

/* ---------- Side block ---------- */

export function renderSide(ctx, state) {
  const { bank, progress } = ctx;
  if (state.page === "mock-paper") {
    return `<h2>Mock paper</h2><p class="small">Write your answers on paper. When you finish, mark each question against its scheme.</p>
      <button type="button" class="linkbtn" data-act="home">Abandon the paper</button>`;
  }
  const run = state.page === "question" || state.page === "summary" ? state.run : null;
  if (run) {
    return `
      <h2>${escapeHtml(run.title)}</h2>
      <div class="navgrid">${run.ids.map((id, i) => {
        const marking = run.marking[id];
        const q = bank.questionById.get(id);
        const cls = marking ? band(questionScore(q, marking.ticks).got / q.marks) : Object.values(progress.draft(id).answers).some(t => t.trim()) ? "answered" : "";
        return `<button type="button" class="nb ${cls}${state.page === "question" && i === run.index ? " current" : ""}" data-goto="${i}" aria-label="Question ${i + 1}">${i + 1}</button>`;
      }).join("")}</div>
      <button type="button" class="linkbtn" data-act="${state.page === "summary" ? "home" : "end-run"}">${state.page === "summary" ? "Back to the overview" : "Finish this run"}</button>`;
  }
  const last = id => progress.lastResult(id);
  const diagnostics = bank.questions.filter(q => q.kind === "diagnostic");
  const checked = diagnostics.length - sweepQueue(bank, last).length;
  const statuses = bank.conceptIds.map(id => conceptStatus(bank, id, last));
  const count = status => statuses.filter(s => s.status === status).length;
  return `
    <h2>Written exam</h2>
    <ul class="wr-sidestats">
      <li>${checked} of ${diagnostics.length} concepts checked</li>
      <li><span class="bad-text">${count("gap")}</span> gaps, <span class="part-text">${count("shaky")}</span> shaky, <span class="good-text">${count("secure")}</span> secure</li>
      <li>${statuses.filter(s => s.overconfident).length} overconfident</li>
    </ul>
    ${state.page === "home" ? "" : '<button type="button" class="linkbtn" data-act="home">Back to the overview</button>'}`;
}
