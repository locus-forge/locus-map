export function colorAlpha(value) {
  if (value === 'transparent' || typeof value !== 'string') return 0;
  if (/^#[\da-f]{3}$/iu.test(value) || /^#[\da-f]{6}$/iu.test(value)) return 1;
  if (/^#[\da-f]{4}$/iu.test(value)) return parseInt(value.at(-1).repeat(2), 16) / 255;
  if (/^#[\da-f]{8}$/iu.test(value)) return parseInt(value.slice(-2), 16) / 255;
  return 0;
}

export const visibleStroke = element => element?.opacity > 0 && colorAlpha(element.strokeColor) > 0 && element.strokeWidth !== 0;

/** Drawing style is derived from persisted native appearance, never a model flag.
 * Text, tiny role glyphs, key samples and unrelated annotations stay crisp. */
export function isSketchTarget(element, legendNodes) {
  const role = element.customData?.locusMap?.role;
  // RoughJS changes the measured curve when its roughness changes.
  if (role === 'shape' && element.fillStyle === 'hachure' && legendNodes?.has(element.customData.locusMap.semanticId)) return false;
  if (role === 'arrow' && element.roundness?.type === 2) return false;
  return !element.isDeleted && ['shape', 'arrow', 'lifeline'].includes(role);
}
export function sketchState(elements = [], legendNodes) {
  const targets = elements.filter(element => isSketchTarget(element, legendNodes));
  if (!targets.length || targets.every(element => element.roughness === 0)) return 'off';
  if (targets.every(element => element.roughness === 1)) return 'on';
  return 'mixed';
}
export function setSketch(elements, enabled, updateElement, legendNodes) {
  const roughness = enabled ? 1 : 0;
  return elements.map(element => isSketchTarget(element, legendNodes) && element.roughness !== roughness
    ? updateElement(element, { roughness }) : element);
}
