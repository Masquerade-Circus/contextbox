import { createContextScope, getContext } from "../../src/index";

export const locale = createContextScope<string>("app:locale");

export function readLocale() {
  return getContext(locale);
}
