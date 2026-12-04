import { acceptBatch } from './accept-batch.mjs';

const received = [
  { id: 'A', date: 'March 1' }, { id: 'A', date: 'March 2' },
  { id: 'B' }, { id: 'B', date: 'March 3' },
];
const archive = [];
acceptBatch(received, rows => archive.push(...rows));
console.log(archive);
