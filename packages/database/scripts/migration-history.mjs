export function assertMigrationHistory(expected, actual) {
  const found = new Map();
  for (const row of actual) {
    const key=String(row.created_at);
    if(found.has(key))throw new Error("Migration history mismatch: duplicate journal entry.");
    found.set(key,row.hash);
  }
  const missing=expected.filter(entry=>{const actual=found.get(String(entry.when));return actual!==entry.hash&&!(typeof entry.windowsHash==="string"&&actual===entry.windowsHash);});
  if(missing.length)throw new Error("Migration history mismatch: "+missing.map(x=>x.tag).join(", "));
  return {applied:expected.length,latest:expected.at(-1)?.tag??null};
}
