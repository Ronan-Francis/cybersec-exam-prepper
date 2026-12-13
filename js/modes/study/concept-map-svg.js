/**
 * Draws the concept map as SVG: chapter hubs, concept dots coloured by performance (multiple choice and
 * written combined), and links. A dashed ring marks a concept you were overconfident on in Written mode.
 * With a concept selected, everything except it and its closest concepts is dimmed.
 */

import { escapeHtml, pad2 } from "../../core/text.js";
import { conceptPerformance } from "./concept-performance.js";

const RELATED_SHOWN = 5;
const n1 = value => value.toFixed(1);

export function renderConceptMap(app, map, layout, selected) {
  const related = selected ? map.relatedConcepts(selected, RELATED_SHOWN).map(([id]) => id) : [];
  const isDimmed = id => selected && id !== selected && !related.includes(id);
  return `<g class="g-edges">${chapterLinks(layout, selected)}${conceptLinks(layout, selected, related)}</g>` +
    `<g class="g-nodes">${layout.hubs.map(hub => chapterHub(hub, selected)).join("")}` +
    `${layout.nodes.map(node => conceptNode(app, map, node, selected, isDimmed(node.id))).join("")}</g>`;
}

function chapterLinks(layout, selected) {
  return layout.nodes.map(node =>
    `<line class="g-link${selected && node.id !== selected ? " dim" : ""}" x1="${n1(node.hub.x)}" y1="${n1(node.hub.cy)}" x2="${n1(node.x)}" y2="${n1(node.cy)}"/>`).join("");
}

/** With nothing selected: faint cross-chapter links. With a selection: its closest concepts, highlighted. */
function conceptLinks(layout, selected, related) {
  if (selected) return related.map(id => `<path class="g-cross on" d="${curve(layout.nodeById.get(selected), layout.nodeById.get(id))}"/>`).join("");
  return layout.crossLinks.map(([a, b]) => `<path class="g-cross" d="${curve(layout.nodeById.get(a), layout.nodeById.get(b))}"/>`).join("");
}

/** A gentle curve bowed towards the centre of the map. */
function curve(a, b) {
  const controlX = ((a.x + b.x) / 2) * 0.55, controlY = ((a.cy + b.cy) / 2) * 0.55;
  return `M${n1(a.x)} ${n1(a.cy)} Q${n1(controlX)} ${n1(controlY)} ${n1(b.x)} ${n1(b.cy)}`;
}

function chapterHub(hub, selected) {
  return `<g class="g-hub${selected ? " dim" : ""}" transform="translate(${n1(hub.x)} ${n1(hub.cy)})">` +
    `<circle r="${hub.r}"/><text class="hub-num" dy="4.5">${pad2(hub.chapter)}</text><text class="hub-label" y="38">${escapeHtml(hub.lines[0])}</text></g>`;
}

function conceptNode(app, map, node, selected, dimmed) {
  const performance = conceptPerformance(app, node.id);
  const concept = map.conceptById.get(node.id);
  const overconfident = performance.written.overconfident;
  const classes = ["g-c", performance.band, node.id === selected ? "sel" : "", dimmed ? "dim" : ""].filter(Boolean).join(" ");
  const label = node.lines.map((line, i) => `<text y="${22 + i * 15}">${escapeHtml(line)}</text>`).join("");
  return `<g class="${classes}" data-concept="${node.id}" role="button" tabindex="0" aria-label="${escapeHtml(`${concept.name}: ${spokenSummary(performance)}`)}" transform="translate(${n1(node.x)} ${n1(node.cy)})">` +
    `${overconfident ? `<circle class="oc-ring" r="${node.r + 4}"/>` : ""}<circle r="${node.r}"/>${label}</g>`;
}

/** What a screen reader hears for a concept dot. */
function spokenSummary({ mcq, written, average }) {
  if (average === null) return "not answered yet";
  const parts = [];
  if (mcq.answered) parts.push(`multiple choice ${pct(mcq.average)}`);
  if (written.answered) parts.push(`written ${pct(written.average)}${written.overconfident ? ", overconfident" : ""}`);
  return `${pct(average)} overall (${parts.join("; ")})`;
}

const pct = fraction => `${Math.round(fraction * 100)}%`;
