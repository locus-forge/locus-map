export function acceptBatch(rows, store) {
  const seen = new Set();
  const accepted = rows.filter(row => {
    if (!row.date || !row.id || seen.has(row.id)) return false;
    seen.add(row.id);
    return true;
  });
  store(accepted);
}
