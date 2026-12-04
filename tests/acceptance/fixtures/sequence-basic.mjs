import { readFileSync } from 'node:fs';
import { declareNamedFixture } from '../fixtures.mjs';
const data = JSON.parse(readFileSync(new URL('./sequence-basic.json', import.meta.url), 'utf8'));
export default map => declareNamedFixture(map, 'sequence-basic', data);
