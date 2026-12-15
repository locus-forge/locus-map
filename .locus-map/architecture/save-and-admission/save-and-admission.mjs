// Purpose: Show an editor why moving or renaming a card leads to different save outcomes.
// Output format: One interactive Locus Map and its PNG.
// Composition: Top-down branching workflow, with a separate path for an uncertain reply.
// Authored with: Locus Draw 0.9.3 and Locus Map 0.6.6+local.1789b31.
import { readFileSync } from "node:fs";
import { Scene, nodeCard, inspectSceneQuality } from "@locus-forge/locus-draw";

const { title, question, steps, flows } = JSON.parse(readFileSync(new URL("./source/workflow.json", import.meta.url), "utf8"));
const width = 450, pitch = 604, span = 2 * pitch + width;

function route(a, b) {
  const center = box => box.x + box.width / 2;
  const dx = Math.sign(b.x - a.x);
  if (a.y === b.y) {
    const y = a.y + a.height / 2;
    return [[center(a) + dx * (width / 2 + 6), y], [(center(a) + center(b)) / 2, y], [center(b) - dx * (width / 2 + 6), y]];
  }
  const x = center(a) + dx * 158, u = center(b);
  const y = a.y + a.height + 6, v = b.y - 6, middle = (y + v) / 2;
  if (!dx) return [[x, y], [x, middle], [u, v]];
  return [[x, y], [x + dx * 32, y + 29], [(x + u) / 2, middle], [u - dx * 32, v - 29], [u, v]];
}

export default function saveAndAdmission({ cardText }) {
  const scene = new Scene({ style: "handwritten", seed: 417 });
  const nodes = [], relations = [], frames = new Map();
  scene.text(0, 0, title, { width: span, align: "center", size: 34, color: "#142E48" });
  scene.text(0, 50, "The viewer checks the drawing. The local service checks whether it can replace the project’s .locus-map.json file.",
    { width: span, align: "center", size: 19, color: "#36536D" });
  let y = 98;
  for (const row of [...new Set(steps.map(step => step.row))]) {
    let height = 0;
    for (const { id, column, label, lines, details, sources } of steps.filter(step => step.row === row)) {
      const before = scene.toObject().elements.length;
      const { frame } = nodeCard(scene, {
        id, x: column * pitch, y, width, title: label, titleSize: cardText.title, strict: true,
        rows: lines.map(text => ({ text: "• " + text, size: cardText.body, minSize: cardText.body, maxLines: 1 })),
      });
      const pivot = id === "compare" || id === "file-check";
      frame.backgroundColor = pivot ? "#EFF7FF" : "#FFFFFF";
      frame.strokeColor = pivot ? "#276492" : "#8EA2B4";
      frame.strokeWidth = pivot ? 2 : 1.5;
      height = Math.max(height, frame.height);
      frames.set(id, frame);
      const elementIds = scene.toObject().elements.slice(before).map(e => e.id);
      nodes.push({ id, label, details, detailsFormat: "commonmark-v1", sources, elementIds, anchorId: frame.id });
    }
    y += height + [76, 109, 109, 109, 26][row];
  }
  for (const flow of flows) {
    const points = route(frames.get(flow.from), frames.get(flow.to));
    const arrow = scene.arrow(points, { color: "#445D74", strokeWidth: 2, roundness: { type: 2 } });
    const [cx, cy] = points[Math.floor(points.length / 2)];
    const caption = scene.text(cx - 104, cy - 10, flow.label, { width: 208, align: "center", size: cardText.caption, color: "#173C5E" });
    relations.push({ ...flow, detailsFormat: "commonmark-v1", kind: "flow", elements: [arrow, caption] });
  }
  scene.text(0, y, "Locus Map 0.6.6+local.1789b31  ·  Draw 0.9.3  ·  Project file saves  ·  Branching workflow",
    { size: cardText.metadata, width: span, align: "center", color: "#546A7F" });
  const report = inspectSceneQuality(scene, { targetDisplayWidth: 1600 });
  if (!report.ok) console.warn(report.findings);
  return { profile: "draw-scene-v1", id: "save-and-admission", title, question, scene, nodes, relations };
}
