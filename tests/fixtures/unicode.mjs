// Use real localized input to exercise Unicode handling independently of the UI copy.
const regions = new Intl.DisplayNames('ru', { type: 'region' });
export const cyrillicName = regions.of('NL');
export const secondCyrillicName = regions.of('LI');
