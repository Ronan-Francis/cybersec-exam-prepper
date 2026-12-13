/**
 * Written mode: practice for the pen-and-paper exam. Its pages are the overview (your concepts and their gaps),
 * a question you answer, reveal and self-mark, the summary at the end of a run, a question browser, and a timed
 * mock paper. A "run" is a list of questions worked through in order: the sweep, gap practice, a browsed topic,
 * or the marking of a mock paper.
 *
 * Typed answers and confidence are saved as you go (see storage/written-progress.js), so leaving loses nothing
 * except a mock paper's timer.
 */

import { $ } from "../../ui/dom.js";
import { sectionsOf, sectionScore, questionScore, gapConcepts, sweepQueue, practiceQueue, buildMockPaper, suggestedMinutes, formatClock, teachBackPrompt } from "../../core/written.js";
import { renderHome, renderQuestionPage, renderRunSummary, renderBrowse, renderMockSetup, renderMockPaper, renderSide } from "./written-pages.js";

const DEFAULT_SHORT = 3;
const DEFAULT_SCENARIO = 2;

export function createWrittenMode(app, { progress = app.writtenProgress } = {}) {
  const { stage, writtenSide } = app.elements;
  const bank = app.writtenBank;
  const ctx = { bank, progress };
  const lastResult = id => progress.lastResult(id);
  const missingChapters = app.chapters.map(c => c.id).filter(id => !bank.topics.some(t => t.chapter === id));

  let state = { page: "home" };
  let listeners = null;
  let clock = null;

  /* ---------- Drawing ---------- */

  function render() {
    stopClock();
    const { page } = state;
    if (page === "home") stage.innerHTML = renderHome(ctx, missingChapters);
    else if (page === "question") stage.innerHTML = renderQuestionPage(ctx, state.run);
    else if (page === "summary") stage.innerHTML = renderRunSummary(ctx, state.run);
    else if (page === "browse") stage.innerHTML = renderBrowse(ctx);
    else if (page === "mock-setup") stage.innerHTML = renderMockSetup(ctx, state.settings, mockEstimate(state.settings));
    else if (page === "mock-paper") {
      stage.innerHTML = renderMockPaper(ctx, state.mock);
      startClock();
    }
    renderSidePanel();
    window.scrollTo(0, 0);
  }

  function renderSidePanel() {
    writtenSide.innerHTML = renderSide(ctx, state);
  }

  /** Shows a page that needs no run, keeping the mock-paper settings. */
  function show(page) {
    state = { page, settings: state.settings };
    render();
  }

  /* ---------- Runs ---------- */

  function startRun(kind, title, ids, index = 0) {
    if (!ids.length) return;
    state = { page: "question", settings: state.settings, run: { kind, title, ids, index, marking: {} } };
    render();
  }

  function startSweep() {
    const queue = sweepQueue(bank, lastResult);
    const ids = (queue.length ? queue : sweepQueue(bank, lastResult, { includeDone: true })).map(q => q.id);
    startRun("sweep", "Quick-check sweep", ids);
  }

  function startPractice(conceptIds, title) {
    startRun("practice", title, practiceQueue(bank, conceptIds, lastResult).map(q => q.id));
  }

  function goTo(index) {
    const { run } = state;
    if (index < 0) return;
    if (index >= run.ids.length) {
      state.page = "summary";
      return render();
    }
    run.index = index;
    state.page = "question";
    render();
  }

  const currentQuestion = () => bank.questionById.get(state.run.ids[state.run.index]);

  function reveal() {
    const question = currentQuestion();
    const draft = progress.draft(question.id);
    if (!draft.conf) return;
    const marking = { conf: draft.conf, answers: { ...draft.answers }, ticks: {} };
    state.run.marking[question.id] = marking;
    progress.saveMark(question.id, { ...questionScore(question, marking.ticks), conf: marking.conf }, { newAttempt: true });
    progress.clearDraft(question.id);
    render();
    stage.querySelector(".wr-scheme")?.scrollIntoView({ block: "start" });
  }

  /** Updates the ticked points, the section and total scores and the saved mark, without redrawing. */
  function tick(input) {
    const question = currentQuestion();
    const marking = state.run.marking[question.id];
    const key = input.dataset.tick;
    const ticked = new Set(marking.ticks[key] ?? []);
    if (input.checked) ticked.add(Number(input.value));
    else ticked.delete(Number(input.value));
    marking.ticks[key] = [...ticked].sort((a, b) => a - b);
    const section = sectionsOf(question).find(s => s.key === key);
    $(`[data-sec-score="${key}"]`, stage).textContent = `${sectionScore(section, marking.ticks[key])} / ${section.marks}`;
    const { got, outOf } = questionScore(question, marking.ticks);
    const total = $("#wrTotal", stage);
    total.textContent = `${got} / ${outOf}`;
    total.className = `${got / outOf >= 0.8 ? "good" : got / outOf >= 0.5 ? "part" : "bad"}-text`;
    progress.saveMark(question.id, { got, outOf, conf: marking.conf });
    fillPrompt();
    renderSidePanel();
  }

  function fillPrompt() {
    const box = $("#teachPrompt", stage);
    const question = currentQuestion();
    if (box) box.value = teachBackPrompt(bank, question, state.run.marking[question.id]);
  }

  async function copyPrompt() {
    fillPrompt();
    const message = $("#teachMsg", stage);
    try {
      await navigator.clipboard.writeText($("#teachPrompt", stage).value);
      message.textContent = "Copied. Paste it into Claude.";
    } catch {
      $(".wr-prompt-box", stage).open = true;
      message.textContent = "Your browser didn't allow the copy: select the prompt below instead.";
    }
  }

  /* ---------- Mock paper ---------- */

  function defaultSettings() {
    const chapters = bank.topics.map(t => t.chapter);
    const settings = { chapters, shortCount: DEFAULT_SHORT, scenarioCount: DEFAULT_SCENARIO, minutes: 0, minutesEdited: false };
    settings.minutes = suggestedMinutes(estimatedMarks(settings));
    return settings;
  }

  /** Average marks for each kind in the chosen chapters, times the counts (limited to what exists). */
  function estimatedMarks({ chapters, shortCount, scenarioCount }) {
    const pool = kind => bank.questions.filter(q => q.kind === kind && chapters.includes(q.chapter));
    const marksFor = (kind, count) => {
      const questions = pool(kind);
      if (!questions.length) return 0;
      const average = questions.reduce((sum, q) => sum + q.marks, 0) / questions.length;
      return Math.round(average * Math.min(count, questions.length));
    };
    return marksFor("short", shortCount) + marksFor("scenario", scenarioCount);
  }

  function mockEstimate(settings) {
    if (!settings.chapters.length) return "Choose at least one topic.";
    if (settings.shortCount + settings.scenarioCount === 0) return "Choose at least one question.";
    const marks = estimatedMarks(settings);
    return `About ${marks} marks. Suggested time: ${suggestedMinutes(marks)} minutes (about 1.2 minutes a mark).`;
  }

  function readMockForm(form) {
    const settings = state.settings;
    settings.chapters = [...form.querySelectorAll('input[name="ch"]:checked')].map(input => Number(input.value));
    settings.shortCount = Number(form.short.value);
    settings.scenarioCount = Number(form.scenario.value);
    const minutes = Number(form.minutes.value);
    if (!settings.minutesEdited) {
      settings.minutes = suggestedMinutes(estimatedMarks(settings));
      form.minutes.value = settings.minutes;
    } else if (minutes >= 1) settings.minutes = minutes;
    $("#mockEstimate", stage).textContent = mockEstimate(settings);
  }

  function startMock() {
    const settings = state.settings;
    if (!settings.chapters.length || settings.shortCount + settings.scenarioCount === 0) return;
    const paper = buildMockPaper(bank, settings);
    if (!paper.questions.length) return;
    state = {
      page: "mock-paper",
      settings,
      mock: { ids: paper.questions.map(q => q.id), marks: paper.marks, minutes: settings.minutes, startedAt: Date.now() }
    };
    render();
  }

  function startClock() {
    const tickClock = () => {
      const element = $("#mockClock", stage);
      if (!element) return stopClock();
      const remaining = state.mock.minutes * 60 - (Date.now() - state.mock.startedAt) / 1000;
      element.textContent = remaining > 0 ? formatClock(remaining) : `Time's up ${formatClock(remaining)}`;
      element.classList.toggle("over", remaining <= 0);
    };
    tickClock();
    clock = setInterval(tickClock, 1000);
  }

  function stopClock() {
    clearInterval(clock);
    clock = null;
  }

  /** Starts the run another mode asked for, if it names something in the bank. */
  function openFromParams({ practise, question }) {
    if (practise && bank.conceptById.has(practise)) return startPractice([practise], `Practise: ${bank.conceptById.get(practise).name}`);
    const target = question && bank.questionById.get(question);
    if (target) startBrowse(target.chapter, bank.questions.filter(q => q.chapter === target.chapter).findIndex(q => q.id === target.id));
  }

  function startBrowse(chapter, index) {
    const topic = bank.topics.find(t => t.chapter === chapter);
    startRun("browse", `Chapter ${chapter}: ${topic.name}`, bank.questions.filter(q => q.chapter === chapter).map(q => q.id), index);
  }

  /* ---------- Events ---------- */

  function handleClick(event) {
    const button = event.target.closest("button");
    if (!button || button.disabled) return;
    const { act } = button.dataset;
    if (button.dataset.goto !== undefined) return goTo(Number(button.dataset.goto));
    if (button.dataset.practiseWritten) {
      const concept = bank.conceptById.get(button.dataset.practiseWritten);
      return startPractice([concept.id], `Practise: ${concept.name}`);
    }
    if (button.dataset.browse) {
      const [chapter, index] = button.dataset.browse.split(":").map(Number);
      return startBrowse(chapter, index);
    }
    if (act === "home") {
      if (state.page === "mock-paper" && !window.confirm("Leave the mock paper? The timer stops and the paper is discarded.")) return;
      return show("home");
    }
    if (act === "sweep") return startSweep();
    if (act === "gaps") return startPractice(gapConcepts(bank, lastResult).map(g => g.id), "Practise your gaps");
    if (act === "practise-these") return startPractice(button.dataset.concepts.split(" "), "Practise these concepts");
    if (act === "browse") return show("browse");
    if (act === "mock-setup") {
      state.settings ??= defaultSettings();
      return show("mock-setup");
    }
    if (act === "print") return window.print();
    if (act === "mock-finish") return startRun("mock", "Marking your mock paper", state.mock.ids);
    if (act === "prev") return goTo(state.run.index - 1);
    if (act === "next") return goTo(state.run.index + 1);
    if (act === "end-run") return goTo(state.run.ids.length);
    if (act === "reveal") return reveal();
    if (act === "teach") return copyPrompt();
  }

  function handleInput(event) {
    const target = event.target;
    if (target.dataset.answer) {
      progress.saveAnswer(currentQuestion().id, target.dataset.answer, target.value);
      return;
    }
    if (target.id === "mockMinutes") state.settings.minutesEdited = true;
    if (target.closest("#mockForm")) readMockForm(target.closest("#mockForm"));
  }

  function handleChange(event) {
    const target = event.target;
    if (target.name === "wrConf") {
      progress.saveConfidence(currentQuestion().id, Number(target.value));
      const reveal = $('[data-act="reveal"]', stage);
      if (reveal) reveal.disabled = false;
      const hint = $("#revealHint", stage);
      if (hint) hint.textContent = "Your answer locks when you reveal.";
      return;
    }
    if (target.dataset.tick) return tick(target);
    if (target.closest("#mockForm")) readMockForm(target.closest("#mockForm"));
  }

  function handleSubmit(event) {
    if (event.target.id !== "mockForm") return;
    event.preventDefault();
    readMockForm(event.target);
    startMock();
  }

  function handleToggle(event) {
    if (event.target.classList?.contains("wr-prompt-box") && event.target.open) fillPrompt();
  }

  return {
    name: "written",
    /** params.practise: a concept to practise; params.question: a written question to open (both from Study). */
    enter(params = {}) {
      state = { page: "home", settings: state.settings };
      listeners = new AbortController();
      const options = { signal: listeners.signal };
      stage.addEventListener("click", handleClick, options);
      stage.addEventListener("input", handleInput, options);
      stage.addEventListener("change", handleChange, options);
      stage.addEventListener("submit", handleSubmit, options);
      stage.addEventListener("toggle", handleToggle, { ...options, capture: true });
      writtenSide.addEventListener("click", handleClick, options);
      writtenSide.hidden = false;
      openFromParams(params);
      if (state.page === "home") render();
    },
    confirmLeave() {
      return state.page !== "mock-paper" || window.confirm("Leave the mock paper? The timer stops and the paper is discarded.");
    },
    leave() {
      stopClock();
      writtenSide.hidden = true;
      listeners.abort();
    }
  };
}
