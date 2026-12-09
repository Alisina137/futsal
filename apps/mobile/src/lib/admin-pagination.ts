/** Pagination for bounded server-side directories. */
export function adminPageCount(total: number, pageSize: number): number {
  return Math.max(1, Math.ceil(total / pageSize));
}
export function adminPageState(page: number, total: number, pageSize: number, disabled = false) {
  const pages = adminPageCount(total, pageSize);
  return { pages, previousDisabled: disabled || page <= 1, nextDisabled: disabled || page * pageSize >= total };
}
