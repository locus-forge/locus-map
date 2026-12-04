// Test-harness policy, not product admission or manufactured browser evidence.
export const ENDPOINT_TOLERANCE = 1; // scene unit
export const CLICK_TOLERANCE = 5; // CSS pixels
export const HANDLE_TOLERANCE = 11; // native 10px point handle + 1px hit margin
const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const globalPoints = arrow => arrow.points.map(([x, y]) => [arrow.x + x, arrow.y + y]);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

export function activationRole(proof, point, zoom) {
  const box = proof.box;
  if (point[0] >= box.x && point[0] <= box.x + box.width && point[1] >= box.y && point[1] <= box.y + box.height) return 'cue';
  const points = globalPoints(proof.arrow);
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i], dx = b[0] - a[0], dy = b[1] - a[1];
    const fraction = Math.max(0, Math.min(1, ((point[0] - a[0]) * dx + (point[1] - a[1]) * dy) / (dx * dx + dy * dy || 1)));
    if (distance(point, [a[0] + fraction * dx, a[1] + fraction * dy]) * zoom <= 6) return 'arrow';
  }
  return null;
}

export function middlePoint(proof) {
  if (proof.arrow.points.length !== 3) throw new Error('Reflow proof requires exactly three points and the interior index 1; two/even paths have no eligible handle.');
  return globalPoints(proof.arrow)[1];
}

export function nativePointState(state) {
  const editor = value => value ? { elementId: value.elementId, selectedPointsIndices: value.selectedPointsIndices ? [...value.selectedPointsIndices] : null,
    isDragging: value.isDragging, lastClickedPoint: value.pointerDownState?.lastClickedPoint } : null;
  return { selectedElementIds: { ...state.selectedElementIds }, selectedLinearElement: editor(state.selectedLinearElement), editingLinearElement: editor(state.editingLinearElement) };
}

export function hasNativePointEditors(state, arrowId) {
  return state.selectedElementIds[arrowId] === true && state.selectedLinearElement?.elementId === arrowId && state.editingLinearElement?.elementId === arrowId;
}

export function onlyMiddleDragging(state, arrowId) {
  return hasNativePointEditors(state, arrowId) && [state.selectedLinearElement, state.editingLinearElement]
    .every(editor => same(editor.selectedPointsIndices, [1]) && editor.lastClickedPoint === 1 && editor.isDragging === true);
}

export function causalActivation(gesture, release) {
  return gesture.kind === 'activation' && gesture.trusted && release.trusted && release.canvas
    && gesture.pointerId === release.pointerId && gesture.generation === release.generation
    && gesture.edgeId === release.edgeId && gesture.role !== null && gesture.role === release.role
    && gesture.maxMovement <= CLICK_TOLERANCE && distance(gesture.client, release.client) <= CLICK_TOLERANCE;
}

export function middleOnlyChange(before, after) {
  if (before.arrow.points.length !== 3 || after.arrow.points.length !== 3) return false;
  const a = globalPoints(before.arrow), b = globalPoints(after.arrow);
  return distance(a[0], b[0]) <= ENDPOINT_TOLERANCE && distance(a[2], b[2]) <= ENDPOINT_TOLERANCE && distance(a[1], b[1]) > ENDPOINT_TOLERANCE
    && same(before.arrow.startBinding, after.arrow.startBinding) && same(before.arrow.endBinding, after.arrow.endBinding)
    && same(before.arrow.boundElements, after.arrow.boundElements) && before.label.originalText === after.label.originalText
    && before.label.id === after.label.id && before.label.containerId === after.label.containerId;
}
