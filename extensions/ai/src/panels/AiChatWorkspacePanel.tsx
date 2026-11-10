import React from 'react';

import AiChatPanel from './chat/AiChatPanel';

/**
 * The AI chat, as its own side-panel tab.
 *
 * The chat used to live inside a single "AI" panel behind a toggle, together
 * with the report constructor. Two tabs instead of one toggle means the panel
 * header is the only switch, so there is no second control to keep in sync.
 *
 * The layout wrapper stays: the composer must be pinned to the bottom of the
 * panel, which a shared outer scroll container would scroll away.
 */
export default function AiChatWorkspacePanel({ servicesManager }: withAppTypes) {
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="min-h-0 flex-1">
        <AiChatPanel servicesManager={servicesManager} />
      </div>
    </div>
  );
}
