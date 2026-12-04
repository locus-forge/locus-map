import { readFileSync } from 'node:fs';
import { declareNamedFixture } from '../fixtures.mjs';
const data = JSON.parse(readFileSync(new URL('./decision-basic.json', import.meta.url), 'utf8'));
export default map => declareNamedFixture(map, 'decision-basic', data);
