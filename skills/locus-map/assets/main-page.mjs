// Editable project main page.
// Build with: locus-map build --source .locus-map/main/main.mjs
// Any card whose `sources` points unambiguously to one library map (.locus-map.json)
// or sketch (.excalidraw) gets automatic ↘ canvas drilldowns and Inspector previews
// without modifying locus-map.toml.
export default function mainPage({ project }) {
  const topics = project?.topics ?? [];
  const title = cleanText(
    project?.title || (project?.name ? `${project.name} — Project Maps` : 'Project Maps'),
    140,
  ) || 'Project Maps';
  const question = 'Which maps and drawings belong to this project library?';

  if (!topics.length) {
    return {
      schemaVersion: 1,
      id: 'main',
      title,
      question,
      profile: 'editorial-v4',
      nodes: [
        {
          id: 'empty-library',
          label: 'No project topics yet',
          kind: 'component',
          technology: 'Library overview',
          body: 'Add a topic folder under .locus-map and rebuild main/main.mjs to populate this overview.',
        },
      ],
      relations: [],
      layout: { mode: 'auto', direction: 'TB' },
      page: { legend: false },
    };
  }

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

  const nodes = topics.map((topic, index) => {
    const id = nodeIdFor(topic.slug, index);
    const label = cleanText(topic.title || topic.slug, 120) || `Topic ${index + 1}`;
    const body = describeTopic(topic);
    return {
      id,
      label,
      kind: 'component',
      technology: kindLabel(topic),
      ...(body && { body }),
      ...(topic.mapPath && { sources: [topic.mapPath] }),
    };
  });

  // Arrange cards in a balanced grid (up to 3 columns) for crisp overview readability.
  const columns = Math.min(3, Math.max(1, Math.ceil(Math.sqrt(nodes.length))));
  const cells = {};
  nodes.forEach((node, index) => {
    cells[node.id] = [Math.floor(index / columns), index % columns];
  });

  return {
    schemaVersion: 1,
    id: 'main',
    title,
    question,
    profile: 'editorial-v4',
    nodes,
    relations: [],
    layout: {
      mode: 'grid',
      gap: [48, 56],
      cells,
    },
    page: { legend: false },
  };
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
