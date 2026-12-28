// Editable project main page.
// Build with: locus-map build --source .locus-map/main/main.mjs
// Any row whose `sources` points unambiguously to one library map (.locus-map.json)
// or sketch (.excalidraw) gets a link marker without modifying locus-map.toml.
// Keep an explanation on the row itself. The link opens a different drawing.
import { Scene, textBox } from '@locus-forge/locus-draw';

export default function mainPage({ project }) {
  const topics = project?.topics ?? [];
  const title = cleanText(
    project?.title || (project?.name ? `${project.name} — Project Maps` : 'Project Maps'),
    140,
  ) || 'Project Maps';
  const question = 'Which maps and drawings belong to this project library?';

  const usedIds = new Set(['main', '__proto__', 'prototype', 'constructor']);
  const nodeIdFor = (slug, index) => {
    const base = String(slug ?? '')
      .replace(/[^A-Za-z0-9._:-]+/gu, '-')
      .replace(/^[^A-Za-z0-9]+/u, '') || `topic-${index + 1}`;
    let candidate = base.slice(0, 120);
    let suffix = 2;
    while (usedIds.has(candidate)) {
      candidate = `${base.slice(0, 110)}-${suffix++}`;
    }
    usedIds.add(candidate);
    return candidate;
  };

  // Keep navigation scan-friendly. Questions and child lists belong in the Inspector.
  const scene = new Scene({ style: 'default', seed: 1 });
  const type = { family: 2, metrics: 'helvetica' };
  const heading = textBox(scene, 0, 0, title, { ...type, size: 26, width: 750 });
  let y = heading.element.height + 24;
  const rows = topics.length ? topics : [{
    slug: 'empty-library',
    title: 'No project topics yet',
    question: 'Add a topic folder under .locus-map and rebuild main/main.mjs to populate this overview.',
  }];
  const nodes = rows.map((topic, index) => {
    const id = nodeIdFor(topic.slug, index);
    const label = cleanText(topic.title || topic.slug, 120) || `Topic ${index + 1}`;
    const status = topics.length ? kindLabel(topic) : 'Getting started';
    const marker = scene.rect(0, y + 4, 4, 15, { color: '#24688b', backgroundColor: '#24688b', fillStyle: 'solid' });
    const name = textBox(scene, 20, y, label, { ...type, size: 19, width: 560 });
    const kind = scene.text(604, y + 2, status, { size: 15, family: 2, color: '#475569' });
    y += name.element.height + 18;
    return {
      id,
      label,
      block: scene.group([marker, name.element, kind]),
      details: describeTopic(topic) || status,
      ...(topic.mapPath && { sources: [topic.mapPath] }),
    };
  });

  return { id: 'main', title, question, profile: 'draw-scene-v1', scene, nodes, relations: [] };
}

function kindLabel(topic) {
  if (topic.status === 'unbuilt') return 'Unbuilt source';
  if (topic.status === 'unavailable') return 'Unavailable';
  return topic.kind === 'sketch' ? 'Drawing' : 'Map';
}

function describeTopic(topic) {
  const parts = [];
  if (topic.question) parts.push(topic.question);
  if (topic.children?.length) {
    const names = topic.children.map(child => child.title || child.slug).slice(0, 4).join(', ');
    const extra = topic.children.length > 4 ? ` +${topic.children.length - 4} more` : '';
    parts.push(`Subtopics: ${names}${extra}.`);
  }
  return cleanText(parts.join(' '), 220);
}

function cleanText(text, max) {
  if (typeof text !== 'string') return '';
  const clean = text
    .replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060\u2063\u2066-\u2069\ufeff]/gu, ' ')
    .replace(/[<>\[\]`]/gu, ch => ({ '<': '‹', '>': '›', '[': '⟦', ']': '⟧', '`': '′' })[ch])
    .replace(/\s+/gu, ' ')
    .trim();
  if (!clean) return '';
  return clean.length > max ? `${clean.slice(0, max - 1).replace(/[\ud800-\udbff]$/u, '')}…` : clean;
}
