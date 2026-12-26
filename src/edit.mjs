// Small, careful text edits, so shared files keep their comments, order and formatting.
// They run before `pnpm install`, which is why there is no YAML library here.

export class EditError extends Error {}

const unquote = (text) =>
  text
    .replace(/\s+#.*$/, '')
    .trim()
    .replace(/^(["'])(.*)\1$/, '$2');

/** Inserts `line(indent)` at the end of a top-level block, unless `matches` finds an existing entry. */
function addToBlock(text, key, entryPattern, matches, line) {
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const lines = text.split(/\r?\n/);
  const start = lines.findIndex((candidate) => candidate.startsWith(`${key}:`));

  if (start === -1) {
    const before = text && !text.endsWith('\n') ? text + eol : text;
    return `${before}${key}:${eol}${line('  ')}${eol}`;
  }
  if (unquote(lines[start].slice(key.length + 1).replace(/^\s*#.*$/, '')) !== '') {
    throw new EditError(`"${key}" is written on one line; put each entry on its own line`);
  }

  let last = start;
  let indent;
  for (let index = start + 1; index < lines.length; index++) {
    const entry = lines[index].match(entryPattern);
    if (entry && (indent === undefined || entry[1] === indent)) {
      if (matches(entry[2])) return text;
      indent = entry[1];
      last = index;
    } else if (/^[^\s#]/.test(lines[index])) {
      break; // the next top-level key
    } else if (/^\s+[^\s#]/.test(lines[index])) {
      last = index; // continues the previous entry
    }
  }
  lines.splice(last + 1, 0, line(indent ?? '  '));
  return lines.join(eol);
}

export function addToYamlList(text, key, value) {
  return addToBlock(
    text,
    key,
    /^(\s*)- +(.*)$/,
    (item) => unquote(item) === value,
    (indent) => `${indent}- ${value}`,
  );
}

export function addToYamlMap(text, key, name, value) {
  const written = /^[\w-]+$/.test(name) ? name : `'${name}'`;
  return addToBlock(
    text,
    key,
    /^(\s+)("[^"]*"|'[^']*'|[^\s#'"][^:]*):/,
    (entry) => unquote(entry) === name,
    (indent) => `${indent}${written}: ${value}`,
  );
}

/** Replaces the text between this section's markers, or appends the section. */
export function replaceSection(text, name, body) {
  const begin = `<!-- BEGIN:${name} -->`;
  const end = `<!-- END:${name} -->`;
  const section = `${begin}\n\n${body.trim()}\n\n${end}`;

  const from = text.indexOf(begin);
  if (from === -1) {
    if (text === '') return `${section}\n`;
    return `${text}${text.endsWith('\n') ? '' : '\n'}\n${section}\n`;
  }
  const to = text.indexOf(end, from);
  if (to === -1) throw new EditError(`the ${name} section has no "${end}" line`);
  return text.slice(0, from) + section + text.slice(to + end.length);
}
