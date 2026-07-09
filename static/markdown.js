/**
 * Minimal, dependency-free Markdown -> HTML renderer.
 * Supports: fenced code blocks, inline code, bold, italic, headings (#-###),
 * unordered/ordered lists, blockquotes, horizontal rules, links, paragraphs.
 * All text is HTML-escaped first, so this is safe to use with untrusted
 * (e.g. model-generated) text.
 */
function escapeHtml(str) {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function renderInline(text) {
  let escaped = escapeHtml(text);

  // Inline code spans first, so their contents are immune to bold/italic/link parsing.
  const codeSpans = [];
  escaped = escaped.replace(/`([^`]+?)`/g, (_, code) => {
    codeSpans.push(code);
    return "\u0000CODE" + (codeSpans.length - 1) + "\u0000";
  });

  // Links: [text](url) — only allow http(s)/mailto to avoid javascript: injection.
  escaped = escaped.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+|mailto:[^\s)]+)\)/g,
    '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');

  // Bold (**text** or __text__)
  escaped = escaped.replace(/\*\*([^*]+?)\*\*/g, "<strong>$1</strong>");
  escaped = escaped.replace(/__([^_]+?)__/g, "<strong>$1</strong>");

  // Italic (*text* or _text_) — after bold, so single markers left over are italics.
  escaped = escaped.replace(/\*([^*]+?)\*/g, "<em>$1</em>");
  escaped = escaped.replace(/(?:^|\W)_([^_]+?)_(?=\W|$)/g, (match, inner) =>
    match.replace("_" + inner + "_", "<em>" + inner + "</em>"));

  // Restore code spans.
  escaped = escaped.replace(/\u0000CODE(\d+)\u0000/g, (_, i) => "<code>" + codeSpans[Number(i)] + "</code>");

  return escaped;
}

function renderMarkdown(markdown) {
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  const html = [];
  let i = 0;

  let listType = null; // 'ul' | 'ol' | null
  const closeList = () => {
    if (listType) {
      html.push(listType === "ul" ? "</ul>" : "</ol>");
      listType = null;
    }
  };

  let paragraphBuf = [];
  const flushParagraph = () => {
    if (paragraphBuf.length) {
      html.push("<p>" + renderInline(paragraphBuf.join(" ")) + "</p>");
      paragraphBuf = [];
    }
  };

  while (i < lines.length) {
    const line = lines[i];

    // Fenced code block.
    const fenceMatch = line.match(/^```(\w*)\s*$/);
    if (fenceMatch) {
      flushParagraph();
      closeList();
      const lang = fenceMatch[1];
      const codeLines = [];
      i++;
      while (i < lines.length && !/^```\s*$/.test(lines[i])) {
        codeLines.push(lines[i]);
        i++;
      }
      i++; // skip closing fence
      const langClass = lang ? ' class="language-' + escapeHtml(lang) + '"' : "";
      html.push("<pre><code" + langClass + ">" + escapeHtml(codeLines.join("\n")) + "</code></pre>");
      continue;
    }

    if (/^\s*$/.test(line)) {
      flushParagraph();
      closeList();
      i++;
      continue;
    }

    const headingMatch = line.match(/^(#{1,6})\s+(.*)$/);
    if (headingMatch) {
      flushParagraph();
      closeList();
      const level = headingMatch[1].length;
      html.push("<h" + level + ">" + renderInline(headingMatch[2]) + "</h" + level + ">");
      i++;
      continue;
    }

    if (/^(-{3,}|\*{3,})\s*$/.test(line)) {
      flushParagraph();
      closeList();
      html.push("<hr>");
      i++;
      continue;
    }

    const quoteMatch = line.match(/^>\s?(.*)$/);
    if (quoteMatch) {
      flushParagraph();
      closeList();
      const quoteLines = [quoteMatch[1]];
      i++;
      while (i < lines.length && /^>\s?(.*)$/.test(lines[i])) {
        quoteLines.push(lines[i].match(/^>\s?(.*)$/)[1]);
        i++;
      }
      html.push("<blockquote>" + renderInline(quoteLines.join(" ")) + "</blockquote>");
      continue;
    }

    const ulMatch = line.match(/^\s*[-*]\s+(.*)$/);
    const olMatch = line.match(/^\s*\d+[.)]\s+(.*)$/);
    if (ulMatch || olMatch) {
      flushParagraph();
      const wantType = ulMatch ? "ul" : "ol";
      if (listType !== wantType) {
        closeList();
        html.push(wantType === "ul" ? "<ul>" : "<ol>");
        listType = wantType;
      }
      const itemText = ulMatch ? ulMatch[1] : olMatch[1];
      html.push("<li>" + renderInline(itemText) + "</li>");
      i++;
      continue;
    }

    closeList();
    paragraphBuf.push(line.trim());
    i++;
  }

  flushParagraph();
  closeList();

  return html.join("\n");
}
