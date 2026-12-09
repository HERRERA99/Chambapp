// HTML of an Odoo html field (the task description) → Markdown, the format Chambapp keeps
// task descriptions in. Covers what Odoo's editor produces: headings, paragraphs, bold,
// italics, strike-through, code, links, nested and check lists, quotes, tables and rules.
// Anything else keeps its text. Runs on a DOM element (the content script's page).

/** Elements whose text never belongs in the description. */
const SKIP = new Set([
  'SCRIPT',
  'STYLE',
  'TEMPLATE',
  'NOSCRIPT',
  'BUTTON',
  'SELECT',
  'INPUT',
  'TEXTAREA',
  'SVG',
  'IFRAME',
  'OBJECT',
  'VIDEO',
  'AUDIO',
]);

const BLOCK = new Set([
  'P',
  'DIV',
  'SECTION',
  'ARTICLE',
  'HEADER',
  'FOOTER',
  'MAIN',
  'ASIDE',
  'NAV',
  'FIGURE',
  'FIGCAPTION',
  'DL',
  'DT',
  'DD',
  'ADDRESS',
  'DETAILS',
  'SUMMARY',
]);

type Context = { pre: boolean };

const escapeText = (text: string) => text.replace(/([\\`*_[\]])/g, '\\$1');

/**
 * Text that starts like a heading, quote or list item ("# 1", "- a", "2. b") would
 * become one; a text node may start a line, so its first marker is escaped.
 */
const escapeStart = (text: string) =>
  text.replace(/^(\s*)([#>+-])(?=\s|$|#)/, '$1\\$2').replace(/^(\s*\d+)([.)])(?=\s|$)/, '$1\\$2');

/** Keeps the spaces around inline content outside its markers (`** a**` is not bold). */
function wrap(content: string, marker: string): string {
  const match = /^(\s*)([\s\S]*?)(\s*)$/.exec(content);
  const [, before = '', inner = '', after = ''] = match ?? [];
  return inner ? `${before}${marker}${inner}${marker}${after}` : content;
}

function isHidden(element: Element): boolean {
  if (element.hasAttribute('hidden') || element.getAttribute('aria-hidden') === 'true') return true;
  const style = element.getAttribute('style') ?? '';
  return /display\s*:\s*none/i.test(style) || element.classList.contains('d-none');
}

function safeUrl(element: Element, attribute: 'href' | 'src'): string | null {
  const raw = element.getAttribute(attribute);
  if (!raw) return null;
  try {
    const url = new URL(raw, element.ownerDocument?.baseURI ?? undefined);
    return ['http:', 'https:', 'mailto:'].includes(url.protocol) ? url.href : null;
  } catch {
    return null;
  }
}

function inlineCode(text: string): string {
  const longest = Math.max(0, ...[...text.matchAll(/`+/g)].map((match) => match[0].length));
  const fence = '`'.repeat(longest + 1);
  const pad = text.startsWith('`') || text.endsWith('`') ? ' ' : '';
  return `${fence}${pad}${text}${pad}${fence}`;
}

function children(node: Node, context: Context): string {
  return [...node.childNodes].map((child) => convert(child, context)).join('');
}

function list(element: Element, context: Context): string {
  const ordered = element.tagName === 'OL';
  const checklist = element.classList.contains('o_checklist');
  let number = Number(element.getAttribute('start') ?? '1') || 1;
  const items = [...element.children].filter((child) => child.tagName === 'LI');
  const lines = items.map((item) => {
    let marker = ordered ? `${number++}.` : '-';
    if (
      checklist ||
      item.classList.contains('o_checked') ||
      item.querySelector(':scope > input[type="checkbox"]')
    )
      marker = `- [${item.classList.contains('o_checked') || item.querySelector(':scope > input[type="checkbox"]:checked') ? 'x' : ' '}]`;
    const body = tidy(children(item, context)).replace(/\n{2,}/g, '\n');
    const indent = ' '.repeat(ordered ? marker.length + 1 : 2);
    return `${marker} ${body.replace(/\n/g, `\n${indent}`)}`.trimEnd();
  });
  return `\n\n${lines.join('\n')}\n\n`;
}

function cellText(cell: Element, context: Context): string {
  return tidy(children(cell, context)).replace(/\n+/g, ' ').replace(/\|/g, '\\|').trim();
}

function table(element: Element, context: Context): string {
  const rows = [...element.querySelectorAll('tr')].filter(
    (row) => row.closest('table') === element,
  );
  const cells = rows
    .map((row) => [...row.children].filter((cell) => /^T[DH]$/.test(cell.tagName)))
    .filter((row) => row.length);
  if (!cells.length) return '';
  const width = Math.max(...cells.map((row) => row.length));
  const line = (row: Element[]) =>
    `| ${Array.from({ length: width }, (_, index) => (row[index] ? cellText(row[index], context) : '')).join(' | ')} |`;
  const [head, ...body] = cells;
  return `\n\n${[line(head!), `|${' --- |'.repeat(width)}`, ...body.map(line)].join('\n')}\n\n`;
}

function convert(node: Node, context: Context): string {
  if (node.nodeType === 3) {
    const text = node.textContent ?? '';
    return context.pre ? text : escapeStart(escapeText(text.replace(/\s+/g, ' ')));
  }
  if (node.nodeType !== 1) return '';
  const element = node as Element;
  const tag = element.tagName.toUpperCase();
  if (SKIP.has(tag) || isHidden(element)) return '';
  switch (tag) {
    case 'BR':
      return context.pre ? '\n' : '  \n';
    case 'HR':
      return '\n\n---\n\n';
    case 'H1':
    case 'H2':
    case 'H3':
    case 'H4':
    case 'H5':
    case 'H6': {
      const text = tidy(children(element, context)).replace(/\s*\n\s*/g, ' ');
      return text ? `\n\n${'#'.repeat(Number(tag[1]))} ${text}\n\n` : '';
    }
    case 'STRONG':
    case 'B':
      return wrap(children(element, context), '**');
    case 'EM':
    case 'I':
      // Odoo uses <i class="fa …"> for icons.
      return element.classList.contains('fa') ? '' : wrap(children(element, context), '*');
    case 'S':
    case 'DEL':
    case 'STRIKE':
      return wrap(children(element, context), '~~');
    case 'CODE':
    case 'KBD':
    case 'SAMP':
      return context.pre ? (element.textContent ?? '') : inlineCode(element.textContent ?? '');
    case 'PRE': {
      const text = (element.textContent ?? '').replace(/\n+$/, '');
      const longest = Math.max(2, ...[...text.matchAll(/`{3,}/g)].map((match) => match[0].length));
      const fence = '`'.repeat(longest + 1);
      return `\n\n${fence}\n${text}\n${fence}\n\n`;
    }
    case 'A': {
      const text = children(element, context);
      const href = safeUrl(element, 'href');
      if (!href || !text.trim()) return text;
      return `[${text.trim()}](${href.replace(/[()\s]/g, encodeURIComponent)})`;
    }
    case 'IMG': {
      const src = safeUrl(element, 'src');
      const alt = escapeText((element.getAttribute('alt') ?? '').trim());
      // Odoo images need its session: a link works, an embedded image would not.
      return src ? `[${alt || 'Imagen'}](${src.replace(/[()\s]/g, encodeURIComponent)})` : alt;
    }
    case 'UL':
    case 'OL':
      return list(element, context);
    case 'LI':
      // An <li> outside a list.
      return `\n\n- ${tidy(children(element, context))}\n\n`;
    case 'BLOCKQUOTE': {
      const text = tidy(children(element, context));
      return text ? `\n\n${text.replace(/^/gm, '> ')}\n\n` : '';
    }
    case 'TABLE':
      return table(element, context);
    default: {
      const text = children(element, context);
      return BLOCK.has(tag) ? `\n\n${text}\n\n` : text;
    }
  }
}

/** Blank lines between blocks only, no trailing spaces except hard breaks. */
function tidy(markdown: string): string {
  return markdown
    .split('\n')
    .map((line) => (/\S {2}$/.test(line) ? line : line.replace(/\s+$/, '')))
    .join('\n')
    .replace(/(?: {2}\n)+(?=\n|$)/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Markdown of an element's content; '' when it has no text. */
export function htmlToMarkdown(root: Element): string {
  return tidy(convert(root, { pre: false }));
}
