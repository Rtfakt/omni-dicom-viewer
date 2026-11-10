import {
  protocolToHtml,
  protocolToPlainText,
  selectionToClipboard,
  textToHtml,
  type TextProtocol,
} from './textProtocol';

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

    expect(html).toContain('font-family:"Times New Roman",serif');
    expect(html).toContain('font-size:14px');
    expect(html).toContain('text-align:center');
    expect(html).toContain('font-weight:bold');
    expect(html).toContain('text-decoration:underline');

    expect(html).toContain('text-align:left');
    expect(html.indexOf('text-align:center')).toBeLessThan(html.indexOf('text-align:left'));
    expect(html).toContain('Rо ОГК (обзорная прямая):');
    expect(html).toContain('В легких видимых очагово-инфильтративных теней не выявлено.');
    expect(html).toContain('&nbsp;');
    const descriptionAt = html.indexOf(
      'В легких видимых очагово-инфильтративных теней не выявлено.'
    );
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

  it('emits the Word-specific rules that stop the Normal style from taking over', () => {
    const html = protocolToHtml(protocol);

    // Word maps its own mso-* properties; plain CSS alone is dropped on import.
    expect(html).toContain('mso-ascii-font-family:"Times New Roman"');
    expect(html).toContain('mso-hansi-font-family:"Times New Roman"');
    expect(html).toContain('mso-fareast-font-family:"Times New Roman"');
    expect(html).toContain('mso-bidi-font-family:"Times New Roman"');
    expect(html).toContain('mso-ansi-font-size:14.0pt');
    expect(html).toContain('mso-bidi-font-size:14.0pt');
    expect(html).toContain('line-height:115%');
    // Left-aligned text must not inherit a word-processor indent.
    expect(html).toContain('text-indent:0');
    // Word reads the fragment markers and the Word document wrapper.
    expect(html).toContain('<!--StartFragment-->');
    expect(html).toContain('<!--EndFragment-->');
    expect(html).toContain('class="WordSection1"');
    expect(html).toContain('mso-ascii-font-family:"Times New Roman"');
  });

  it('declares the typography in the stylesheet as a fallback for stripped inline styles', () => {
    const html = protocolToHtml(protocol);

    expect(html).toContain('<style>');
    expect(html).toContain('.ProtocolRegion');
    expect(html).toContain('.ProtocolParagraph');
  });

  it('wraps emphasis in tags so importers that ignore CSS keep bold and underline', () => {
    const html = protocolToHtml(protocol);
    const region = html.slice(html.indexOf('ProtocolRegion'));

    expect(region).toContain('<b><u>Rо ОГК (обзорная прямая):</u></b>');
  });

  it('keeps literal line breaks inside a paragraph as <br>', () => {
    const html = protocolToHtml({ region: '', paragraphs: ['первая\nвторая'] });

    expect(html).toContain('первая<br />вторая');
  });

  it('formats free-form sheet text with the same typography', () => {
    const html = textToHtml('Черновой текст');

    expect(html).toContain('Черновой текст');
    expect(html).toContain('font-size:14px');
    expect(html).toContain('font-family:"Times New Roman",serif');
  });
});

describe('selectionToClipboard', () => {
  afterEach(() => {
    document.body.innerHTML = '';
    window.getSelection()?.removeAllRanges();
  });

  function selectAll(node: Element) {
    const range = document.createRange();
    range.selectNodeContents(node);
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
  }

  it('rewrites a manual selection with the Word-safe rules', () => {
    document.body.innerHTML = `
      <div id="sheet">
        <p data-protocol-region=""><b><u>Rо ОГК</u></b></p>
        <p data-protocol-paragraph="">Описание</p>
      </div>`;
    const sheet = document.getElementById('sheet') as HTMLElement;
    selectAll(sheet);

    const payload = selectionToClipboard(sheet);

    expect(payload).not.toBeNull();
    expect(payload?.html).toContain("mso-hansi-font-family:'Times New Roman'");
    expect(payload?.html).toContain('font-size:14px');
    expect(payload?.html).toContain('<b><u>Rо ОГК</u></b>');
    expect(payload?.text).toBe('Rо ОГК\nОписание');
    // JSX indentation must not turn into empty lines in Word.
    expect(payload?.html).not.toContain('<br>');
    // Internal markers are not part of the report.
    expect(payload?.html).not.toContain('data-protocol-');
  });

  it('ignores selections outside the sheet', () => {
    document.body.innerHTML = '<div id="sheet"><p>Внутри</p></div><p id="outside">Снаружи</p>';
    const sheet = document.getElementById('sheet') as HTMLElement;
    const outside = document.getElementById('outside') as HTMLElement;
    selectAll(outside);

    expect(selectionToClipboard(sheet)).toBeNull();
  });

  it('returns null for a collapsed selection', () => {
    document.body.innerHTML = '<div id="sheet"><p>Внутри</p></div>';
    const sheet = document.getElementById('sheet') as HTMLElement;

    expect(selectionToClipboard(sheet)).toBeNull();
  });
});
