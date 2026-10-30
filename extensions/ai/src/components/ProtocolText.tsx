import React from 'react';

import { protocolTypographyStyle, type TextProtocol } from '../protocols/textProtocol';

type ProtocolTextProps = {
  protocol: TextProtocol;
};

export default function ProtocolText({ protocol }: ProtocolTextProps) {
  return (
    <div data-protocol-text="" style={protocolTypographyStyle}>
      {protocol.region ? (
        <p
          data-protocol-region=""
          style={{
            margin: '0 0 8px',
            textAlign: 'center',
            fontWeight: 'bold',
            textDecoration: 'underline',
          }}
        >
          {protocol.region}
        </p>
      ) : null}
      {protocol.paragraphs.map((paragraph, index) => (
        <p
          key={`${index}-${paragraph}`}
          data-protocol-paragraph=""
          style={{
            margin: index === 0 ? 0 : '8px 0 0',
            textAlign: 'left',
            whiteSpace: 'pre-wrap',
          }}
        >
          {paragraph}
        </p>
      ))}
      {protocol.conclusion ? (
        <>
          <p
            aria-hidden="true"
            data-protocol-gap=""
            style={{ margin: 0 }}
          >
            {'\u00a0'}
          </p>
          <p
            data-protocol-conclusion=""
            style={{ margin: 0, textAlign: 'left', whiteSpace: 'pre-wrap' }}
          >
            {protocol.conclusion}
          </p>
        </>
      ) : null}
    </div>
  );
}
