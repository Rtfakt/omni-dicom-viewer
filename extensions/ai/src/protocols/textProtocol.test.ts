import { protocolToHtml, protocolToPlainText, type TextProtocol } from './textProtocol';

const protocol: TextProtocol = {
  region: 'Rо ОГК (обзорная прямая):',
  paragraphs: ['В легких видимых очагово-инфильтративных теней не выявлено.'],
  conclusion: 'ЗАКЛЮЧЕНИЕ: Видимой патологии не выявлено.',
};

describe('textProtocol', () => {
  it('keeps a blank line between the description and the conclusion', () => {
    expect(protocolToPlainText(protocol)).toBe(
      [
        'Rо ОГК (обзорная прямая):',
        'В легких видимых очагово-инфильтративных теней не выявлено.',
        '',
        'ЗАКЛЮЧЕНИЕ: Видимой патологии не выявлено.',
      ].join('\n')
    );
  });

  it('formats the region as a centered bold underline and the description from the start of the line', () => {
    const html = protocolToHtml(protocol);

    expect(html).toContain("font-family:'Times New Roman', Times, serif");
    expect(html).toContain('font-size:14pt');
    expect(html).toContain('text-align:center;font-weight:bold;text-decoration:underline');
    expect(html).toContain('text-align:left');
    expect(html.indexOf('text-align:center')).toBeLessThan(html.indexOf('text-align:left'));
    expect(html).toContain('Rо ОГК (обзорная прямая):');
    expect(html).toContain('В легких видимых очагово-инфильтративных теней не выявлено.');
    expect(html).toContain('<p style="margin:0;');
    expect(html).toContain('&nbsp;</p>');
    const descriptionAt = html.indexOf('В легких видимых очагово-инфильтративных теней не выявлено.');
    const gapAt = html.indexOf('&nbsp;');
    const conclusionAt = html.indexOf('ЗАКЛЮЧЕНИЕ: Видимой патологии не выявлено.');
    expect(descriptionAt).toBeLessThan(gapAt);
    expect(gapAt).toBeLessThan(conclusionAt);
  });

  it('escapes protocol text in the clipboard html', () => {
    const html = protocolToHtml({
      region: 'Область <исследования>',
      paragraphs: ['a & b'],
    });

    expect(html).toContain('Область &lt;исследования&gt;');
    expect(html).toContain('a &amp; b');
    expect(html).not.toContain('Область <исследования>');
  });
});
