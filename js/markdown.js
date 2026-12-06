import { escapeHTML } from './utils.js';

function applyInline(text) {
  let out = escapeHTML(text);
  // Inline code
  out = out.replace(/`([^`]+)`/g, '<code>$1</code>');
  // Bold
  out = out.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  // Underline (++texto++)
  out = out.replace(/\+\+([^+]+)\+\+/g, '<u>$1</u>');
  // Italic
  out = out.replace(/(^|[^*])\*([^*]+)\*(?!\*)/g, '$1<em>$2</em>');
  out = out.replace(/(^|[^_])_([^_]+)_(?!_)/g, '$1<em>$2</em>');
  return out;
}

function highlightHTML(html, query) {
  if (!query || !query.trim()) return html;
  const escaped = query.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`(${escaped})`, 'gi');
  // Only highlight text outside HTML tags
  return html.replace(/(<[^>]+>)|([^<]+)/g, (match, tag, text) => {
    if (tag) return tag;
    return text.replace(re, '<mark>$1</mark>');
  });
}

function parseListLine(line) {
  const indentMatch = line.match(/^([ \t]*)/);
  const indent = indentMatch ? indentMatch[1].replace(/\t/g, '  ').length : 0;
  const rest = line.slice(indentMatch ? indentMatch[0].length : 0);

  // Checklist item
  const chkMatch = rest.match(/^[-*]\s+\[([ xX])\]\s+(.+)$/);
  if (chkMatch) {
    const checked = chkMatch[1].toLowerCase() === 'x';
    return {
      tag: 'ul',
      indent,
      liOpenTag: '<li class="md-check">',
      content: `${checked ? '☑' : '☐'} ${applyInline(chkMatch[2])}`
    };
  }

  // Unordered list item
  const ulMatch = rest.match(/^[-*•]\s+(.+)$/);
  if (ulMatch) {
    return {
      tag: 'ul',
      indent,
      liOpenTag: '<li>',
      content: applyInline(ulMatch[1])
    };
  }

  // Ordered list item
  const olMatch = rest.match(/^\d+\.\s+(.+)$/);
  if (olMatch) {
    return {
      tag: 'ol',
      indent,
      liOpenTag: '<li>',
      content: applyInline(olMatch[1])
    };
  }

  return null;
}

export function renderMarkdown(raw, highlightQuery = '') {
  if (!raw || !String(raw).trim()) return '';
  const lines = String(raw).replace(/\r\n/g, '\n').split('\n');
  const out = [];
  const listStack = []; // [{ tag: 'ul'|'ol', indent: number, liOpen: boolean }]
  let paraBuf = [];

  const flushPara = () => {
    if (paraBuf.length) {
      out.push(`<p>${paraBuf.map(applyInline).join('<br>')}</p>`);
      paraBuf = [];
    }
  };

  const popList = () => {
    const frame = listStack.pop();
    if (!frame) return;
    if (frame.liOpen) out.push('</li>');
    out.push(`</${frame.tag}>`);
  };

  const closeLists = () => {
    while (listStack.length) popList();
  };

  const pushListItem = (item) => {
    if (!listStack.length) {
      out.push(`<${item.tag}>`);
      listStack.push({ tag: item.tag, indent: item.indent, liOpen: true });
      out.push(`${item.liOpenTag}${item.content}`);
      return;
    }

    let top = listStack[listStack.length - 1];

    // Deeper indentation (>= 2 spaces over parent list) -> nest inside open <li>
    if (item.indent >= top.indent + 2) {
      out.push(`<${item.tag}>`);
      listStack.push({ tag: item.tag, indent: item.indent, liOpen: true });
      out.push(`${item.liOpenTag}${item.content}`);
      return;
    }

    // Less indentation -> close deeper nested lists back to matching level
    while (listStack.length > 1 && item.indent < listStack[listStack.length - 1].indent) {
      popList();
    }

    top = listStack[listStack.length - 1];
    if (top.tag !== item.tag) {
      popList();
      out.push(`<${item.tag}>`);
      listStack.push({ tag: item.tag, indent: item.indent, liOpen: true });
      out.push(`${item.liOpenTag}${item.content}`);
      return;
    }

    if (top.liOpen) out.push('</li>');
    out.push(`${item.liOpenTag}${item.content}`);
    top.liOpen = true;
  };

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) {
      flushPara();
      closeLists();
      continue;
    }

    // Headings
    const hMatch = trimmed.match(/^(#{1,3})\s+(.+)$/);
    if (hMatch) {
      flushPara();
      closeLists();
      const level = hMatch[1].length;
      out.push(`<h${level}>${applyInline(hMatch[2])}</h${level}>`);
      continue;
    }

    // Blockquote
    const bqMatch = trimmed.match(/^>\s?(.*)$/);
    if (bqMatch) {
      flushPara();
      closeLists();
      out.push(`<blockquote>${applyInline(bqMatch[1])}</blockquote>`);
      continue;
    }

    // Lists (unordered, ordered, checklists — with nested indentation support)
    const listItem = parseListLine(line);
    if (listItem) {
      flushPara();
      pushListItem(listItem);
      continue;
    }

    closeLists();
    paraBuf.push(line);
  }

  flushPara();
  closeLists();

  const html = out.join('');
  return highlightQuery ? highlightHTML(html, highlightQuery) : html;
}

export function highlightPlain(text, query) {
  const safe = escapeHTML(text || '');
  if (!query || !query.trim()) return safe;
  const escaped = query.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return safe.replace(new RegExp(`(${escaped})`, 'gi'), '<mark>$1</mark>');
}
