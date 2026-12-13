# Brief: Written exam section for CSSP Exam Prep

## Prompt

Add a **Written** mode to CSSP Exam Prep to prepare for the COMP09031 written exam. The exam is a sit-down, pen-and-paper paper. It is not multiple choice, and its length and mark allocation aren't known yet. The goal is to **find what I don't know, then teach it back** until I can explain it. Concepts matter most. Questions should mix scenarios and concepts, with a smaller share on tools.

### Sources and scope

- Cover all 15 topics: the 10 existing chapters plus 5 new ones.
  11. SQL injection
  12. OS command injection
  13. Ethical hacking and the penetration-test process
  14. Malware artefacts and indicators of compromise
  15. Writing YARA rules
- Sources: `CSSP Complete Lecture Slides (3).pdf` (202 pages; the new topics are on pp. 184–202) and `CSSP Lecture notes.txt`.
- **The slides set the scope.** Every question must be answerable from the slides. Model answers may use the lecture notes for depth, but tag those marking points as **extra credit**. Extra credit also covers optional links to other chapters. It's bonus depth that isn't needed for full marks. For topics 11–15 the notes repeat the slides word for word, so there is no notes-only material there.
- A marking scheme can offer more marks than the question is worth (as in "any four of these"). A self-marked score is capped at the question's marks.
- The slides don't teach YARA syntax or show an injection attack string. Rule-writing and code-fix questions are marked on reasoning, and the syntax in model answers is illustrative only.
- No worked calculations (LSB, slack space, UTC sums). Explain the idea in words. The lecturer called these "awareness only".
- Follow the existing scope rules in memory: lean towards the slides, flag any slide/notes conflict, and keep the "fine internals" exclusions.
- Follow the wording rules from tester feedback: plain words, no lifted slide-table fragments, and each marking point one concrete idea.

### Question bank (about 75 questions, plus diagnostics)

| Kind | Count | Shape |
|---|---|---|
| Diagnostic prompts | 1 per concept (about 56 existing + new concepts) | One or two sentences: "Explain X" or "Why does Y matter?". Used for the gap sweep. |
| Short answer | about 45 (about 3 per topic) | 2–5 marks: define, compare, explain why, give an example. |
| Structured scenario | about 30 (about 2 per topic) | 15–25 marks, parts (a)/(b)/(c) built on one case. |

- **Scenarios:** mostly new, unseen but realistic cases (a GP clinic, a council portal, a small online shop, a university lab). Some reuse lecture cases (HSE 2021, the exposed admin API, the Cedar shop).
- **Tools** (a minority, all four kinds):
  - Read output and interpret it. For example `Get-Item -Stream *` output or an MFTECmd row: say what it shows and what it doesn't prove.
  - Choose and justify a tool: Sysinternals Streams, PowerShell, fsutil, Autopsy, MFTECmd or YARA.
  - Write a short YARA rule by hand from a described sample: strings plus a condition.
  - Write a safe code fix, such as a parameterised query instead of string concatenation, or a process API with fixed arguments instead of a shell string.
- Each question carries:
  - `id`, `chapter`, `concepts[]`, `kind` (diagnostic, short or scenario) and `marks`
  - the prompt and its parts
  - a **model answer**
  - a **marking scheme**: a list of points, each with marks, its source (`slides p.N` or `notes`) and an `extraCredit` flag
  - common mistakes
- Store questions in `data/written/NN-topic.json`. New concepts go into `data/concepts.json` so they appear on the Study map.

### How it works

1. **Diagnostic sweep.** One prompt per concept across all 15 topics:
   - rate your confidence (1–3)
   - write a short answer
   - reveal the marking points and tick the ones you hit

   Gaps are low scores, plus **overconfidence**: rated sure, scored low.
2. **Go deep on gaps.** Weak concepts get short-answer and scenario questions. The same flow applies: confidence, answer, reveal the scheme, tick the points.
3. **Teach back.** A "Teach it back" button copies a prompt to paste into Claude. It contains the question, my answer, the marking scheme, the points I ticked and my confidence, and tells Claude to:
   - mark strictly against the scheme and quote the points I missed
   - ask 2–3 follow-up "why" or "what if" questions, one at a time, until I can explain each gap in my own words
   - finish with a one-line summary of what I now understand and what still needs work
4. **Mock paper.** A timed paper with a length setting (the real format is unknown). It defaults to a mix of short and scenario questions across topics. I write the answers on real paper, then self-mark each question from its scheme.

### App integration

- A new mode at `#written`, a fourth tab beside Quiz, Infinite and Study. It follows the existing mode pattern in `js/modes/` and the router.
- Written results feed the Study concept map's colours, kept separate from MCQ marks but combined into the concept's status. Concept cards link to that concept's written questions.
- Typed answers are saved in `localStorage` under the existing key's namespace, so you can come back to them.
- Keep the no-build, no-dependency setup. Extend `npm test` to check the written bank:
  - required fields are present
  - marks add up
  - every concept id exists
  - every point has a source

### Delivery order

1. Draft new concepts and the written questions for topics 11–15, then the diagnostics for all concepts. Review them against the slides and flag conflicts.
2. Build the Written mode: sweep, practice, teach-back prompt, mock paper.
3. Write the questions for topics 1–10.
4. Wire results into the Study map, add tests, and update the README.
