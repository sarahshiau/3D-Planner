/** Keep an in-use resource visible and explain why retrying immediately won't help. */
export function resourceDeleteError(error: unknown, fallback: string): string {
  return (error as {status?: number} | null)?.status === 409
    ? '此項目仍被使用，請先移除相關引用再刪除。'
    : fallback;
}
