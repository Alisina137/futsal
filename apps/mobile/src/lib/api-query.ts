/** Encode request filters without changing the endpoint-specific omission policy. */
export function apiQueryParams(filters: object, omitBlank = false): URLSearchParams {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (value === undefined) continue;
    if (omitBlank && (value === null || String(value).trim() === "")) continue;
    params.set(key, String(value));
  }
  return params;
}
