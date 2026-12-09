/** Retain localized validation details and use the operation's Chinese message for other failures. */
export function plannerErrorText(error: unknown, fallback: string): string {
  const message = error instanceof Error ? error.message : error;
  return typeof message === 'string' && /\p{Script=Han}/u.test(message) ? message.trim() : fallback;
}
