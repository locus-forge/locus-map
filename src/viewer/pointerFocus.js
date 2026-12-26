// Chromium can retain :focus-visible when a pointer grabs a control that
// already has keyboard focus. Keep focus for shortcuts and reset on blur.
export function markPointerFocus(element) {
  element.dataset.focusOrigin = 'pointer';
}

export function markKeyboardFocus(element) {
  element.dataset.focusOrigin = 'keyboard';
}

export function clearPointerFocus(element) {
  delete element.dataset.focusOrigin;
}
