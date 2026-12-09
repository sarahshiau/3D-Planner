export type UiText = (message: string, params?: Record<string, unknown>) => string;

/** Render the source-language message when building a view without an active UI locale. */
export const sourceText: UiText = (message, params) =>
  params
    ? message.replace(/{{(\w+)}}/g, (token, name: string) => String(params[name] ?? token))
    : message;
