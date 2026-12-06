export function assertMigrationHistory(expected, actual) {
  const found = new Map();
  for (const row of actual) {
    const key=String(row.created_at);
    if(found.has(key))throw new Error("Migration history mismatch: duplicate journal entry.");
    found.set(key,row.hash);
  }
  const missing=expected.filter(entry=>found.get(String(entry.when))!==entry.hash);
  if(missing.length)throw new Error("Migration history mismatch: "+missing.map(x=>x.tag).join(", "));
  return {applied:expected.length,latest:expected.at(-1)?.tag??null};
}
