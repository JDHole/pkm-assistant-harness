/** Leading `<context>` block emitted by core/contextBlock; we strip at most one. */
export const contextBlockPrefix = /^<(context|kontekst)>\n(?:[\s\S]*?)\n<\/\1>\n\n/;

export function withoutContextBlock(content: string): string {
  return content.replace(contextBlockPrefix, '');
}
