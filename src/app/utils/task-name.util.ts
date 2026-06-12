/** 比對專案名稱是否與既有名稱重複（trim 後精確比對）。 */
export function isDuplicateTaskName(
  name: string,
  existingNames: readonly string[]
): boolean {
  const normalized = String(name ?? '').trim();
  if (!normalized) {
    return false;
  }

  return existingNames.some((existing) => String(existing ?? '').trim() === normalized);
}
