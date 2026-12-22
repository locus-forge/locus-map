import { drawArrowPoint } from './drawArrow.js';

const ends = ['startBinding', 'endBinding'];
const modern = binding => binding != null && Object.hasOwn(binding, 'mode');

// Excalidraw 0.18.1 restores focus and uses focus/gap to move ordinary arrows.
// Only elbows use its fixed-point path. Keep that representation inside the editor.
export function applyEditorBindings(elements) {
  for (const arrow of elements) {
    if (arrow.type !== 'arrow') continue;
    for (const field of ends) {
      const binding = arrow[field];
      if (!modern(binding)) continue;
      arrow[field] = {
        elementId: binding.elementId, focus: 0, gap: 3,
        ...(arrow.elbowed && { fixedPoint: binding.fixedPoint }),
      };
    }
  }
}

// A repair or edit that loses or changes a target must reach semantic admission.
// Recover only the port metadata of the same arrow end on the same target.
export function createPortableBindingMapper(source) {
  if (!source.some(el => el.type === 'arrow' && ends.some(field => modern(el[field])))) {
    return elements => elements;
  }
  const original = new Map(source.map(element => [element.id, element]));
  return elements => {
    const current = new Map(elements.map(element => [element.id, element]));
    return elements.map(arrow => {
      if (arrow.type !== 'arrow') return arrow;
      const before = original.get(arrow.id);
      let result = arrow;
      for (const field of ends) {
        const prior = before?.[field], target = arrow[field]?.elementId;
        if (!modern(prior) || !target || prior.elementId !== target) continue;
        const card = current.get(target);
        if (!card || !original.has(target)) continue;
        const point = drawArrowPoint(arrow, field, card);
        const previous = drawArrowPoint(before, field, original.get(target));
        // Preserve the author's exact coordinates on restore and unrelated edits.
        const moved = point && previous && point.some((value, i) => Math.abs(value - previous[i]) > 1e-9);
        if (result === arrow) result = { ...arrow };
        result[field] = moved ? { ...prior, fixedPoint: point } : prior;
      }
      return result;
    });
  };
}
