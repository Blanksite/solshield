/** Puts values into a fixed English template. The interface translates the template, never the values. */
export const fillTemplate = (template: string, ...values: Array<string | number>) =>
  template.replace(/\{(\d+)\}/g, (_, index: string) => String(values[Number(index)] ?? ""));
