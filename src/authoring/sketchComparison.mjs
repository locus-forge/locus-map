import { canonicalJson } from '../bundle/safety.js';
import { sketchSettings } from '../bundle/sketch.js';

const versions = ['base', 'edited', 'candidate'];
const ignoredFields = new Set(['id', 'version', 'versionNonce', 'updated', 'isDeleted', 'index']);
const equal = (left, right) => left === right || canonicalJson(left) === canonicalJson(right);
const byVersion = read => Object.fromEntries(versions.map(version => [version, read(version)]));
const authorKey = element => {
  const key = element.customData?.locusMapSketchKey;
  return typeof key === 'string' && key.trim() && key.isWellFormed() ? key : undefined;
};

function indexElements(drawings) {
  const rows = [];
  const active = byVersion(version => drawings[version].elements.filter(element => !element.isDeleted));
  const byId = byVersion(() => new Map());
  const byKey = new Map();
  const addRow = key => {
    const row = { id: rows.length, key, elements: {} };
    rows.push(row);
    return row;
  };
  const connect = (row, version, element) => {
    row.elements[version] = element;
    byId[version].set(element.id, row);
  };

  for (const version of versions) {
    for (const element of active[version]) {
      const key = authorKey(element);
      if (!key) continue;
      if (!byKey.has(key)) byKey.set(key, {});
      const occurrences = byKey.get(key);
      occurrences[version] = Object.hasOwn(occurrences, version) ? null : element;
    }
  }
  for (const [key, occurrences] of byKey) {
    if (versions.some(version => occurrences[version] === null)) continue;
    const row = addRow(key);
    for (const version of versions) {
      if (occurrences[version]) connect(row, version, occurrences[version]);
    }
  }

  // Base and edited belong to one declared editing lineage. Draw's seed can
  // allocate the same native ID to a different element in a regenerated scene.
  for (const element of active.base) {
    if (!byId.base.has(element.id)) connect(addRow(), 'base', element);
  }
  for (const element of active.edited) {
    if (byId.edited.has(element.id)) continue;
    const prior = byId.base.get(element.id);
    const row = prior && !prior.elements.edited && authorKey(prior.elements.base) === authorKey(element)
      ? prior : addRow();
    connect(row, 'edited', element);
  }
  for (const element of active.candidate) {
    if (!byId.candidate.has(element.id)) connect(addRow(), 'candidate', element);
  }

  const hasUnkeyed = byVersion(version => [...byId[version].values()].some(row => !row.key));
  for (const row of rows) {
    const candidateMissing = !row.elements.candidate && hasUnkeyed.candidate;
    const priorMissing = !row.elements.base && !row.elements.edited && (hasUnkeyed.base || hasUnkeyed.edited);
    if (row.key && !candidateMissing && !priorMissing) row.correspondence = 'author-key';
    else if (!active.candidate.length || !(active.base.length || active.edited.length)) {
      row.correspondence = 'empty-scene';
    } else row.correspondence = 'unknown';
  }
  return { rows, active, byId };
}

function nativeGroups(active, byId) {
  const memberships = new Map();
  const groups = byVersion(version => {
    const groups = new Map();
    for (const element of active[version]) {
      for (const groupId of element.groupIds ?? []) {
        if (!groups.has(groupId)) groups.set(groupId, new Set());
        groups.get(groupId).add(byId[version].get(element.id));
      }
    }
    return new Map([...groups].map(([id, members]) => {
      const ids = [...members].map(row => row.id).sort((left, right) => left - right);
      const key = ids.join(',');
      if (!memberships.has(key)) memberships.set(key, { id: memberships.size, elementRows: ids });
      return [id, {
        membership: memberships.get(key), members,
        ambiguous: [...members].some(row => row.correspondence === 'unknown'),
      }];
    }));
  });
  return { groups, memberships: [...memberships.values()] };
}

function groupRows(rows, groups, byId) {
  const parents = rows.map(row => row.id);
  function root(id) {
    while (parents[id] !== id) {
      parents[id] = parents[parents[id]];
      id = parents[id];
    }
    return id;
  }
  const join = (left, right) => { parents[root(left.id)] = root(right.id); };
  for (const version of versions) {
    for (const { members } of groups[version].values()) {
      const first = members.values().next().value;
      for (const row of members) join(row, first);
    }
    for (const row of byId[version].values()) {
      const container = byId[version].get(row.elements[version].containerId);
      if (container) join(row, container);
    }
  }
  const result = new Map();
  for (const row of rows) {
    const id = root(row.id);
    if (!result.has(id)) result.set(id, []);
    result.get(id).push(row);
  }
  return result.values();
}

function referenceFields(element, byId, groups) {
  const ambiguous = new Set();
  const fields = Object.fromEntries(Object.entries(element).filter(([field]) => !ignoredFields.has(field)));
  function reference(id, field) {
    const row = byId.get(id);
    if (!row || row.correspondence === 'unknown') ambiguous.add(field);
    return row?.id ?? id;
  }
  for (const field of ['containerId', 'frameId']) {
    if (fields[field] != null) fields[field] = reference(fields[field], field);
    else delete fields[field];
  }
  for (const field of ['startBinding', 'endBinding']) {
    if (fields[field]) fields[field] = { ...fields[field], elementId: reference(fields[field].elementId, field) };
    else delete fields[field];
  }
  if (fields.boundElements?.length) {
    fields.boundElements = fields.boundElements.map(binding => ({ ...binding, id: reference(binding.id, 'boundElements') }));
  } else delete fields.boundElements;
  if (fields.boundElementIds?.length) {
    fields.boundElementIds = fields.boundElementIds.map(id => reference(id, 'boundElementIds'));
  } else delete fields.boundElementIds;
  if (fields.groupIds?.length) {
    // Native group IDs are local to one scene. A group is compared by its members.
    fields.groupIds = fields.groupIds.map(id => {
      const group = groups.get(id);
      if (group.ambiguous) ambiguous.add('groupIds');
      return group.membership.id;
    });
  } else delete fields.groupIds;
  return { fields, ambiguous };
}

function statusOf({ base, edited, candidate }) {
  if (equal(base, edited)) return equal(base, candidate) ? undefined : 'candidate-only';
  if (equal(edited, candidate)) return 'already-incorporated';
  if (equal(base, candidate)) return 'edited-only';
  return 'conflict';
}

function fieldChange(field, values, candidateUnknown = false) {
  const status = candidateUnknown ? 'unknown' : statusOf(values);
  return status && { field, status, values };
}

function compareElement(row, drawings, byId, groups) {
  const details = byVersion(version => row.elements[version]
    ? referenceFields(row.elements[version], byId[version], groups[version])
    : { fields: {}, ambiguous: new Set() });
  const presence = byVersion(version => !!row.elements[version]);
  const unknown = row.correspondence === 'unknown';
  const fields = [];
  const uncertainPresence = unknown && (presence.candidate ? { base: null, edited: null, candidate: true }
    : { ...presence, candidate: null });
  const presenceChange = fieldChange('$presence', uncertainPresence || presence, unknown);
  if (presenceChange) fields.push(presenceChange);
  const keys = new Set(presence.edited || presence.candidate
    ? versions.flatMap(version => Object.keys(details[version].fields)) : []);
  for (const field of [...keys].sort()) {
    if (field === 'fileId') continue;
    const ambiguous = versions.some(version => details[version].ambiguous.has(field));
    const values = byVersion(version => details[version].fields[field]);
    const localEdit = !equal(values.base, values.edited);
    if (unknown && (!presence.base || !presence.edited || !localEdit)) continue;
    if (presence.base && (!presence.edited || !presence.candidate)
      && (presence.edited ? !localEdit : equal(values.base, values.candidate))) continue;
    if (ambiguous && !statusOf(values)) continue;
    const change = fieldChange(field, values, unknown || ambiguous);
    if (change) fields.push(change);
  }

  const assetIds = byVersion(version => row.elements[version]?.fileId);
  const images = byVersion(version => assetIds[version] === undefined
    ? undefined : drawings[version].files?.[assetIds[version]]?.dataURL);
  const imageStatus = unknown
    ? presence.base && presence.edited && images.base !== images.edited && 'unknown'
    : (presence.edited || presence.candidate) && statusOf(images);
  if (imageStatus) fields.push({ field: '$embeddedImage', status: imageStatus, values: assetIds });
  return {
    id: row.id,
    ...(row.key ? { authorKey: row.key } : {}),
    correspondence: row.correspondence,
    elementIds: byVersion(version => row.elements[version]?.id ?? null),
    fields,
  };
}

function groupStatus(elements) {
  const statuses = new Set(elements.flatMap(element => element.fields.map(field => field.status)));
  if (statuses.has('conflict')) return 'conflict';
  if (statuses.has('unknown')) return 'unknown';
  if (statuses.has('edited-only') && statuses.has('candidate-only')) return 'independent';
  return statuses.has('edited-only') ? 'edited-only'
    : statuses.has('candidate-only') ? 'candidate-only'
      : statuses.has('already-incorporated') ? 'already-incorporated' : 'unchanged';
}

/** Three-way comparison of admitted sketches without changing any drawing. */
export function compareSketches(drawings) {
  const { rows, active, byId } = indexElements(drawings);
  const { groups: native, memberships } = nativeGroups(active, byId);
  const groups = [...groupRows(rows, native, byId)].map((members, id) => {
    const elements = members.map(row => compareElement(row, drawings, byId, native));
    return { id, status: groupStatus(elements), elements };
  });
  const settings = byVersion(version => sketchSettings(drawings[version].appState));
  const settingKeys = new Set(versions.flatMap(version => Object.keys(settings[version])));
  const drawingFields = [...settingKeys].sort().flatMap(field => {
    const change = fieldChange(field, byVersion(version => settings[version][field]));
    return change ? [change] : [];
  });
  const sharedOrder = byVersion(version => active[version]
    .map(element => byId[version].get(element.id))
    .filter(row => row.key && versions.every(phase => row.elements[phase]))
    .map(row => row.id));
  const orderChange = fieldChange('$order', sharedOrder);
  if (orderChange) drawingFields.push(orderChange);
  // Unkeyed elements can still be matched within the editing session.
  const localOrder = version => active[version].map(el => byId[version].get(el.id))
    .filter(row => row.elements.base && row.elements.edited).map(row => row.id);
  const baseOrder = localOrder('base'), editedOrder = localOrder('edited');
  if (baseOrder.length !== sharedOrder.base.length && !equal(baseOrder, editedOrder)) {
    drawingFields.push({ field: '$localOrder', status: 'unknown',
      values: { base: baseOrder, edited: editedOrder, candidate: null } });
  }
  return { groups, drawingFields, memberships };
}
