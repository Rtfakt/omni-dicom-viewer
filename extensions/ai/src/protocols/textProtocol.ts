/**
 * Layout shared by every text protocol in the description sheet and on copy.
 * Future protocols should pass a TextProtocol into the sheet store instead of
 * a raw string, so these rules stay in one place:
 * - Times New Roman, 14pt
 * - region: centered, bold, underlined
 * - description paragraphs: left-aligned, starting at the beginning of the line
 * - one blank line between the description and the conclusion
 */

export const PROTOCOL_FONT_FAMILY = "'Times New Roman', Times, serif";
export const PROTOCOL_FONT_SIZE = '14pt';
export const PROTOCOL_LINE_HEIGHT = 1.15;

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

const PROTOCOL_FONT_CSS = `font-family:${PROTOCOL_FONT_FAMILY};font-size:${PROTOCOL_FONT_SIZE};line-height:${PROTOCOL_LINE_HEIGHT};color:#000000;`;

/**
 * HTML fragment for the clipboard so a paste into a word processor keeps
 * the same font, size, and alignment as the sheet.
 */
export function protocolToHtml(protocol: TextProtocol): string {
  const parts: string[] = [];

  if (protocol.region) {
    parts.push(
      `<p style="margin:0 0 8px;text-align:center;font-weight:bold;text-decoration:underline;${PROTOCOL_FONT_CSS}">${escapeHtml(protocol.region)}</p>`
    );
  }

  protocol.paragraphs.forEach((paragraph, index) => {
    const margin = index === 0 ? '0' : '8px 0 0';
    parts.push(
      `<p style="margin:${margin};text-align:left;${PROTOCOL_FONT_CSS}">${escapeHtml(paragraph)}</p>`
    );
  });

  if (protocol.conclusion) {
    parts.push(`<p style="margin:0;${PROTOCOL_FONT_CSS}">&nbsp;</p>`);
    parts.push(
      `<p style="margin:0;text-align:left;${PROTOCOL_FONT_CSS}">${escapeHtml(protocol.conclusion)}</p>`
    );
  }

  return `<!DOCTYPE html><html><body><!--StartFragment-->${parts.join('')}<!--EndFragment--></body></html>`;
}

export function copyTextProtocol(protocol: TextProtocol): Promise<void> {
  const plain = protocolToPlainText(protocol);
  const html = protocolToHtml(protocol);

  const writeRich =
    typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write
      ? navigator.clipboard.write([
          new ClipboardItem({
            'text/plain': new Blob([plain], { type: 'text/plain' }),
            'text/html': new Blob([html], { type: 'text/html' }),
          }),
        ])
      : Promise.reject();

  return writeRich.catch(() => navigator.clipboard.writeText(plain));
}
