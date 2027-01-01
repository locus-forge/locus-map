export const DIAGRAM_TYPE_MAX_LENGTH = 64;

export function isValidDiagramType(value) {
  if (
    typeof value !== 'string'
    || value.length < 1
    || value.length > DIAGRAM_TYPE_MAX_LENGTH
    || value.trim() !== value
  ) {
    return false;
  }
  if (['__proto__', 'constructor', 'prototype'].includes(value)) return false;
  const first = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  const allowed = first + '._:/- ';
  return first.includes(value.at(0)) && value.split('').every(character => allowed.includes(character));
}
