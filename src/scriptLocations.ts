import { parseTree, type ParseError } from "jsonc-parser";

export type ScriptLocation = {
  name: string;
  command: string;
  line: number;
  column: number;
  keyLength: number;
};

/** Locate string-valued keys in the top-level scripts object, not matching values. */
export function getScriptLocations(text: string): ScriptLocation[] {
  const errors: ParseError[] = [];
  const root = parseTree(text, errors, { disallowComments: true });
  if (errors.length || root?.type !== "object") return [];

  const scripts = root.children?.filter((property) => property.children?.[0].value === "scripts")
    .pop()?.children?.[1];
  if (scripts?.type !== "object") return [];

  const locations = new Map<string, ScriptLocation>();
  const breaks = /\r\n|\n|\r/g;
  let nextBreak = breaks.exec(text);
  let line = 0;
  let lineStart = 0;
  for (const property of scripts.children ?? []) {
    const [key, value] = property.children ?? [];
    if (!key || value?.type !== "string") continue;
    while (nextBreak && nextBreak.index < key.offset) {
      line++;
      lineStart = breaks.lastIndex;
      nextBreak = breaks.exec(text);
    }
    locations.set(key.value, {
      name: key.value,
      command: value.value,
      line,
      column: key.offset - lineStart,
      keyLength: key.length
    });
  }
  return [...locations.values()];
}
