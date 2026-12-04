/** Browser metrics are accepted only within the card tier allocated by the presentation owner. */
export function textExceedsSlot(measured, slot, tolerance = 1) {
  if (![measured?.width, measured?.height, measured?.lines, slot?.width, slot?.height, slot?.maxLines, tolerance].every(Number.isFinite)) return true;
  return measured.width > slot.width + tolerance || measured.height > slot.height + tolerance || measured.lines > slot.maxLines;
}
