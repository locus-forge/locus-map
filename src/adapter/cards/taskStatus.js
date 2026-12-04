import { presentation } from '@locus-forge/locus-draw/scene';

const editorial = presentation.EDITORIAL_V2.palette;
const reference = presentation.C4_REFERENCE.palette;
const fills = new Map([
  ['draft', reference.external.fill],
  ['planning', reference.component.fill],
  ['planned', reference.component.fill],
  ['doing', editorial.caution.fill],
  ['review', editorial.accent.fill],
  ['done', editorial.positive.fill],
  ['blocked', editorial.negative.fill],
]);

// Reserve the archive prefix in the card's metadata tier; quote a literal source value using it.
export function taskCardStatus(status, archived = false) {
  const text = status.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060\u2063\u2066-\u2069\ufeff]/gu, ' ')
    .replace(/[<>\[\]`]/gu, char => ({ '<': '‹', '>': '›', '[': '⟦', ']': '⟧', '`': '′' })[char]).replace(/\s+/gu, ' ').trim() || '—';
  const prefix = archived ? 'Archived · ' : '';
  const quote = /^(?:Archived · |(?:#{1,6}|[-+*]|\d+\.)\s)/u.test(text);
  const budget = 55 - prefix.length - (quote ? 2 : 0);
  const label = text.length <= budget ? text : text.slice(0, budget - 1).replace(/[\ud800-\udbff]$/u, '') + '…';
  return prefix + (quote ? '“' + label + '”' : label);
}

export function taskStatusColor(status) {
  return fills.get(taskCardStatus(status)) ?? reference.external.fill;
}
