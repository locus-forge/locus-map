import { isPlainText, isReservedKey } from './safety.js';
import { isEditorialPresentationProfile } from './diagramPresentation.js';

/** Areas describe reading membership, never runtime ownership or coordinates. */
export function validateLayoutAreas(layout, nodeIds, report, presentationProfile) {
  if (layout?.areas === undefined) return;
  const areas = layout.areas, known = new Set(nodeIds), byId = new Map(), owners = new Map();
  const id = value => typeof value === 'string' && value.length <= 128
    && /^[A-Za-z0-9][A-Za-z0-9._:-]*$/u.test(value) && !isReservedKey(value);
  if (!['semantic', 'decision'].includes(layout.family)) report('AREA_FAMILY', '/layout/areas', 'Areas require a semantic or decision view.');
  if (!Array.isArray(areas) || areas.length < 1 || areas.length > 64) {
    report('INVALID_AREAS', '/layout/areas', 'Declare 1–64 reading areas.');
    return;
  }
  areas.forEach((area, index) => {
    const path = `/layout/areas/${index}`;
    if (!area || typeof area !== 'object' || Array.isArray(area)) { report('INVALID_AREA', path, 'An area must be an object.'); return; }
    for (const key of Object.keys(area)) if (!['id', 'title', 'subtitle', 'notes', 'nodeIds', 'parentId', 'style'].includes(key)) report('UNKNOWN_FIELD', `${path}/${key}`, 'Unsupported area field.');
    if (!id(area.id)) report('INVALID_AREA_ID', `${path}/id`, 'Use a stable area ID.');
    if (byId.has(area.id)) report('DUPLICATE_AREA', path, 'Area IDs must be unique.');
    byId.set(area.id, area);
    if (typeof area.title !== 'string' || !area.title.trim() || area.title.length > 256 || !isPlainText(area.title)) report('INVALID_AREA_TITLE', `${path}/title`, 'Use a nonempty plain-text title of at most 256 characters.');
    if (area.subtitle !== undefined && (typeof area.subtitle !== 'string' || !area.subtitle.trim() || area.subtitle.length > 120 || !isPlainText(area.subtitle))) report('INVALID_AREA_SUBTITLE', `${path}/subtitle`, 'Use nonempty plain text of at most 120 characters.');
    if (area.style !== undefined && !['dashed', 'tinted', 'outline'].includes(area.style)) report('INVALID_AREA_STYLE', `${path}/style`, 'Use dashed, tinted or outline.');
    if (presentationProfile === 'c4-reference-v1' && area.style !== undefined && area.style !== 'dashed') report('INVALID_AREA_STYLE', `${path}/style`, 'C4 reference areas use dashed boundaries.');
    if (isEditorialPresentationProfile(presentationProfile) && area.style !== undefined && !['tinted', 'outline'].includes(area.style)) report('INVALID_AREA_STYLE', `${path}/style`, 'Editorial areas use tinted or outline boundaries.');
    if (area.notes !== undefined) {
      if (!Array.isArray(area.notes) || area.notes.length > 8) report('INVALID_AREA_NOTES', `${path}/notes`, 'Declare at most eight area notes.');
      const noteIds = new Set();
      for (const [noteIndex, note] of (Array.isArray(area.notes) ? area.notes : []).slice(0, 8).entries()) {
        const notePath = `${path}/notes/${noteIndex}`;
        if (!note || typeof note !== 'object' || Array.isArray(note) || Object.keys(note).some(key => !['id', 'text'].includes(key))) {
          report('INVALID_AREA_NOTE', notePath, 'Area notes require only id and text.'); continue;
        }
        if (!id(note.id)) report('INVALID_AREA_ID', `${notePath}/id`, 'Use a stable area-note ID.');
        if (noteIds.has(note.id)) report('DUPLICATE_ID', `${notePath}/id`, 'Area-note IDs must be unique within the area.');
        noteIds.add(note.id);
        if (typeof note.text !== 'string' || !note.text.trim() || note.text.length > 240 || !isPlainText(note.text)) report('INVALID_AREA_NOTE', `${notePath}/text`, 'Use nonempty plain text of at most 240 characters.');
      }
    }
    if (area.parentId !== undefined && !id(area.parentId)) report('INVALID_AREA_ID', `${path}/parentId`, 'Use a stable parent ID.');
    if (!Array.isArray(area.nodeIds) || area.nodeIds.length > 500) { report('INVALID_AREA_MEMBERS', `${path}/nodeIds`, 'Declare direct node IDs.'); return; }
    area.nodeIds.forEach((nodeId, memberIndex) => {
      const p = `${path}/nodeIds/${memberIndex}`;
      if (!known.has(nodeId)) report('UNKNOWN_AREA_NODE', p, 'The node is outside this view.');
      if (owners.has(nodeId)) report('DUPLICATE_AREA_MEMBER', p, 'A node has exactly one direct area owner.');
      owners.set(nodeId, area.id);
    });
  });
  areas.forEach((area, index) => {
    if (!area || typeof area !== 'object') return;
    const path = `/layout/areas/${index}`;
    if (area.parentId !== undefined && !byId.has(area.parentId)) report('UNKNOWN_AREA_PARENT', path, 'The parent area is not declared.');
    if (!area.nodeIds?.length && !areas.some(child => child?.parentId === area.id)) report('EMPTY_AREA', path, 'An area needs a node or child area.');
    const seen = new Set();
    let next = area;
    while (next) {
      if (seen.has(next.id)) { report('AREA_CYCLE', path, 'Area containment must be acyclic.'); break; }
      seen.add(next.id); next = byId.get(next.parentId);
    }
  });
}
