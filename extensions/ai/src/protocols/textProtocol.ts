/**
 * Layout shared by every text protocol in the description sheet and on copy.
 * Future protocols should pass a TextProtocol into the sheet store instead of
 * a raw string, so these rules stay in one place:
 * - Times New Roman, 14pt
 * - region: centered, bold, underlined
 * - description paragraphs: left-aligned, starting at the beginning of the line
 * - one blank line between the description and the conclusion
 *
 * Word does not reuse what the browser rendered when a report is pasted: it
 * re-imports the clipboard HTML into its own document and silently drops rules
 * it cannot map, falling back to its Normal style (a different font and size).
 * Every rule below is therefore written in the form each consumer expects:
 * plain CSS for Pages, Google Docs and the browser, and the `mso-*` equivalents
 * Word writes itself for Word on Windows and macOS. The rules are repeated in
 * the document stylesheet as well, so a paragraph that loses its inline style
 * keeps the protocol typography.
 *
 * The size is written in pixels on purpose. macOS HTML importers (Pages, TextEdit
 * and anything else going through NSAttributedString) resolve a CSS `pt` value
 * at 96dpi and then treat the result as points, so `font-size:14pt` reaches them
 * as 18.67pt. A `px` value is taken over unchanged, so 14px arrives as exactly
 * 14pt. Word reads `mso-ansi-font-size`, which keeps the real 14pt there.
 */

export const PROTOCOL_FONT_FAMILY = "'Times New Roman', Times, serif";
export const PROTOCOL_FONT_SIZE = '14pt';
export const PROTOCOL_LINE_HEIGHT = 1.15;

/** Word's own spelling of the same values, used inside the clipboard HTML. */
const WORD_FONT_FAMILY = '"Times New Roman"';
const WORD_FONT_SIZE = '14.0pt';
const WORD_LINE_HEIGHT = '115%';

/**
 * CSS size for the HTML importers that treat `pt` as `px`. 14px is what Pages
 * turns into 14pt, so the pasted report keeps the sheet's size.
 */
const CSS_FONT_SIZE = '14px';

/** 8px in the sheet is 6pt in a word processor at 96dpi, and 8px for Pages. */
const REGION_SPACING = '8px';
const PARAGRAPH_SPACING = '8px';

export const protocolTypographyStyle = {
  fontFamily: PROTOCOL_FONT_FAMILY,
  fontSize: PROTOCOL_FONT_SIZE,
  lineHeight: PROTOCOL_LINE_HEIGHT,
} as const;

export type TextProtocol = {
  /** Study region. Rendered centered, bold, and underlined. */
  region: string;
  /** Description paragraphs. Each starts at the left edge on its own line. */
  paragraphs: string[];
  /** Conclusion. A blank line is always inserted before it. */
  conclusion?: string;
};

export function protocolToPlainText(protocol: TextProtocol): string {
  const lines = [];

  if (protocol.region) {
    lines.push(protocol.region);
  }

  lines.push(...protocol.paragraphs);

  if (protocol.conclusion) {
    lines.push('', protocol.conclusion);
  }

  return lines.join('\n');
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** Keeps the line breaks a paragraph may carry without relying on `pre-wrap`. */
function escapeMultilineHtml(value: string): string {
  return escapeHtml(value).replace(/\r\n|\r|\n/g, '<br />');
}

const FONT_STYLE = [
  `font-family:${WORD_FONT_FAMILY},serif`,
  `mso-ascii-font-family:${WORD_FONT_FAMILY}`,
  `mso-hansi-font-family:${WORD_FONT_FAMILY}`,
  `mso-fareast-font-family:${WORD_FONT_FAMILY}`,
  `mso-bidi-font-family:${WORD_FONT_FAMILY}`,
  `font-size:${CSS_FONT_SIZE}`,
  `mso-ansi-font-size:${WORD_FONT_SIZE}`,
  `mso-bidi-font-size:${WORD_FONT_SIZE}`,
  `line-height:${WORD_LINE_HEIGHT}`,
  'color:#000000',
].join(';');

type ParagraphOptions = {
  align?: 'left' | 'center';
  bold?: boolean;
  underline?: boolean;
  marginTop?: string;
  marginBottom?: string;
};

function paragraphStyle({
  align = 'left',
  bold = false,
  underline = false,
  marginTop = '0',
  marginBottom = '0',
}: ParagraphOptions): string {
  const parts = [
    FONT_STYLE,
    `text-align:${align}`,
    'text-indent:0',
    `margin-top:${marginTop}`,
    `margin-bottom:${marginBottom}`,
    'margin-left:0',
    'margin-right:0',
  ];

  if (bold) {
    parts.push('font-weight:bold', 'mso-bidi-font-weight:bold');
  }

  if (underline) {
    parts.push('text-decoration:underline', 'text-underline:single');
  }

  return parts.join(';');
}

function paragraph(content: string, options: ParagraphOptions, className: string): string {
  // Single-quoted attribute so the CSS can keep Word's double-quoted font name.
  return `<p class="${className}" style='${paragraphStyle(options)}'>${content}</p>`;
}

function regionParagraph(region: string): string {
  // The <b>/<u> tags keep the emphasis even in importers that ignore the
  // matching inline CSS properties.
  return paragraph(
    `<b><u>${escapeMultilineHtml(region)}</u></b>`,
    {
      align: 'center',
      bold: true,
      underline: true,
      marginBottom: REGION_SPACING,
    },
    'ProtocolRegion'
  );
}

function textParagraph(text: string, marginTop = '0', className = 'ProtocolParagraph'): string {
  return paragraph(escapeMultilineHtml(text), { align: 'left', marginTop }, className);
}

function gapParagraph(): string {
  return paragraph('&nbsp;', { align: 'left' }, 'ProtocolGap');
}

const STYLESHEET = [
  '@page WordSection1 { size: 595.3pt 841.9pt; margin: 56.7pt 56.7pt 56.7pt 56.7pt; }',
  'div.WordSection1 { page: WordSection1; }',
  `body { font-family:${WORD_FONT_FAMILY},serif; font-size:${CSS_FONT_SIZE}; line-height:${WORD_LINE_HEIGHT}; }`,
  'p, li, div, span {',
  `  font-family:${WORD_FONT_FAMILY},serif;`,
  `  mso-ascii-font-family:${WORD_FONT_FAMILY};`,
  `  mso-hansi-font-family:${WORD_FONT_FAMILY};`,
  `  mso-fareast-font-family:${WORD_FONT_FAMILY};`,
  `  mso-bidi-font-family:${WORD_FONT_FAMILY};`,
  `  font-size:${CSS_FONT_SIZE};`,
  `  mso-ansi-font-size:${WORD_FONT_SIZE};`,
  `  mso-bidi-font-size:${WORD_FONT_SIZE};`,
  `  line-height:${WORD_LINE_HEIGHT};`,
  '  color:#000000;',
  '  margin:0pt;',
  '  text-indent:0pt;',
  '}',
  '.ProtocolRegion { text-align:center; font-weight:bold; mso-bidi-font-weight:bold; text-decoration:underline; text-underline:single; }',
  '.ProtocolParagraph, .ProtocolConclusion { text-align:left; }',
  '.ProtocolGap { text-align:left; }',
].join('\n');

function wordDocument(blocks: string[]): string {
  return [
    '<html xmlns:o="urn:schemas-microsoft-com:office:office" ',
    'xmlns:w="urn:schemas-microsoft-com:office:word" ',
    'xmlns="http://www.w3.org/TR/REC-html40">',
    '<head>',
    '<meta http-equiv="Content-Type" content="text/html; charset=utf-8" />',
    '<meta name="ProgId" content="Word.Document" />',
    '<meta name="Generator" content="Omni DICOM Viewer" />',
    '<style>',
    STYLESHEET,
    '</style>',
    '</head>',
    '<body lang="ru-RU">',
    '<!--StartFragment--><div class="WordSection1">',
    blocks.join(''),
    '</div><!--EndFragment-->',
    '</body>',
    '</html>',
  ].join('');
}

/**
 * HTML fragment for the clipboard so a paste into a word processor keeps
 * the same font, size, and alignment as the sheet.
 */
export function protocolToHtml(protocol: TextProtocol): string {
  const blocks: string[] = [];

  if (protocol.region) {
    blocks.push(regionParagraph(protocol.region));
  }

  protocol.paragraphs.forEach((paragraphText, index) => {
    blocks.push(textParagraph(paragraphText, index === 0 ? '0' : PARAGRAPH_SPACING));
  });

  if (protocol.conclusion) {
    blocks.push(gapParagraph());
    blocks.push(textParagraph(protocol.conclusion, '0', 'ProtocolConclusion'));
  }

  return wordDocument(blocks);
}

/**
 * Clipboard HTML for free-form sheet text (no protocol selected yet). It follows
 * the same typography so copying never falls back to Word's Normal style.
 */
export function textToHtml(text: string): string {
  return wordDocument([textParagraph(text)]);
}

function emphasisTag(node: HTMLElement, tag: 'b' | 'u') {
  const alreadyApplied = Array.from(node.children).some(
    child => child.tagName.toLowerCase() === tag
  );

  if (alreadyApplied) {
    return;
  }

  node.innerHTML = `<${tag}>${node.innerHTML}</${tag}>`;
}

/** Turns literal newlines into <br> so the layout survives without `pre-wrap`. */
function newlinesToBreaks(node: HTMLElement) {
  const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
  const textNodes: Text[] = [];

  while (walker.nextNode()) {
    textNodes.push(walker.currentNode as Text);
  }

  textNodes.forEach(textNode => {
    const value = textNode.nodeValue ?? '';
    if (!value.includes('\n')) {
      return;
    }

    const fragment = document.createDocumentFragment();
    value.split('\n').forEach((part, index) => {
      if (index > 0) {
        fragment.appendChild(document.createElement('br'));
      }
      fragment.appendChild(document.createTextNode(part));
    });

    textNode.parentNode?.replaceChild(fragment, textNode);
  });
}

/**
 * Removes the whitespace the JSX indentation leaves between block elements.
 * A cloned selection keeps those text nodes and Word turns each of them into an
 * extra empty line, so the pasted report would gain blank lines it never had.
 */
function stripLayoutWhitespace(container: HTMLElement) {
  const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
  const removable: Text[] = [];

  while (walker.nextNode()) {
    const node = walker.currentNode as Text;
    const parent = node.parentElement;
    const isStructuralParent =
      parent !== null && (parent.tagName === 'DIV' || parent.tagName === 'BODY');

    if (isStructuralParent && !node.nodeValue?.trim()) {
      removable.push(node);
    }
  }

  removable.forEach(node => node.remove());
}

/**
 * Rewrites a cloned DOM fragment with the same inline rules `protocolToHtml`
 * emits, so a manual selection copies exactly like the Copy button.
 */
function applyWordStyles(container: HTMLElement) {
  stripLayoutWhitespace(container);
  newlinesToBreaks(container);

  container.querySelectorAll<HTMLElement>('p, div').forEach(node => {
    const isRegion = node.hasAttribute('data-protocol-region');
    const isGap = node.hasAttribute('data-protocol-gap');

    // Internal markers must not reach the clipboard.
    Array.from(node.attributes)
      .filter(attribute => attribute.name.startsWith('data-'))
      .forEach(attribute => node.removeAttribute(attribute.name));
    node.removeAttribute('style');
    node.setAttribute(
      'style',
      paragraphStyle(
        isRegion
          ? {
              align: 'center',
              bold: true,
              underline: true,
              marginBottom: REGION_SPACING,
            }
          : { align: 'left' }
      )
    );

    if (isRegion) {
      emphasisTag(node, 'u');
      emphasisTag(node, 'b');
    } else if (isGap && !node.textContent?.trim()) {
      node.innerHTML = '&nbsp;';
    }
  });
}

/**
 * Plain-text flavour of a cloned block structure: one line per paragraph, a
 * blank line for the gap paragraph, no doubling from block-level margins.
 */
function blockPlainText(container: HTMLElement): string {
  const blocks = Array.from(container.querySelectorAll('p'));
  const lines = blocks.map(block => {
    const value = (block.textContent ?? '').replace(/\u00a0/g, ' ').trimEnd();
    return value;
  });

  const text = lines.length ? lines : [container.textContent ?? ''];
  return text
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Clipboard flavours for a manual copy inside the sheet. Word re-imports
 * whatever the browser put on the clipboard, so without this the hand-selected
 * text falls back to the same restyled paste the Copy button used to produce.
 * Returns null when the selection is not inside `root`.
 */
export function selectionToClipboard(root: HTMLElement): { html: string; text: string } | null {
  if (typeof window === 'undefined' || !window.getSelection) {
    return null;
  }

  const selection = window.getSelection();
  if (!selection || selection.rangeCount === 0 || selection.isCollapsed) {
    return null;
  }

  const range = selection.getRangeAt(0);
  const ancestor = range.commonAncestorContainer;

  if (!root.contains(ancestor) && ancestor !== root) {
    return null;
  }

  const container = document.createElement('div');
  container.setAttribute('class', 'WordSection1');
  container.appendChild(range.cloneContents());
  applyWordStyles(container);

  if (!container.textContent?.trim()) {
    return null;
  }

  // The DOM serializer escapes the quotes of the CSS font name (`&quot;`);
  // single quotes are equivalent CSS and keep the clipboard markup readable.
  const styled = container.innerHTML.replace(/&quot;/g, "'");

  return {
    html: wordDocument([styled]),
    text: blockPlainText(container),
  };
}

async function writeRichClipboard(html: string, plain: string): Promise<boolean> {
  const clipboard = typeof navigator === 'undefined' ? null : navigator.clipboard;
  if (!clipboard?.write || typeof ClipboardItem === 'undefined') {
    return false;
  }

  try {
    await clipboard.write([
      new ClipboardItem({
        'text/html': new Blob([html], { type: 'text/html' }),
        'text/plain': new Blob([plain], { type: 'text/plain' }),
      }),
    ]);
    return true;
  } catch (error) {
    console.warn('Rich clipboard write failed, falling back:', error);
    return false;
  }
}

function extractFragment(html: string): string | null {
  if (typeof DOMParser === 'undefined') {
    return null;
  }

  const parsed = new DOMParser().parseFromString(html, 'text/html');
  const section = parsed.querySelector('.WordSection1');

  return section ? section.innerHTML : parsed.body?.innerHTML || null;
}

/**
 * Last rich-text resort for browsers that refuse the async clipboard write
 * (an unfocused document, an iframe without clipboard permissions, Safari
 * quirks). Copying a real selection keeps the HTML flavour instead of silently
 * degrading the report to unformatted text.
 */
function copyWithSelection(html: string): boolean {
  if (
    typeof document === 'undefined' ||
    !document.body ||
    typeof document.execCommand !== 'function' ||
    typeof window === 'undefined' ||
    !window.getSelection
  ) {
    return false;
  }

  const fragment = extractFragment(html);
  if (!fragment) {
    return false;
  }

  const container = document.createElement('div');
  container.setAttribute('data-protocol-clipboard', '');
  container.setAttribute('aria-hidden', 'true');
  container.style.cssText = 'position:fixed;top:0;left:-10000px;margin:0;padding:0;';
  container.innerHTML = fragment;
  document.body.appendChild(container);

  const selection = window.getSelection();

  try {
    if (!selection) {
      return false;
    }

    selection.removeAllRanges();
    const range = document.createRange();
    range.selectNodeContents(container);
    selection.addRange(range);

    return document.execCommand('copy');
  } catch (error) {
    return false;
  } finally {
    container.remove();
  }
}

async function copyRichText(html: string, plain: string): Promise<void> {
  if (await writeRichClipboard(html, plain)) {
    return;
  }

  if (copyWithSelection(html)) {
    return;
  }

  await navigator.clipboard.writeText(plain);
}

export function copyTextProtocol(protocol: TextProtocol): Promise<void> {
  return copyRichText(protocolToHtml(protocol), protocolToPlainText(protocol));
}

export function copyReportText(text: string): Promise<void> {
  return copyRichText(textToHtml(text), text);
}
