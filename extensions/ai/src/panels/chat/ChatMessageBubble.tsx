import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, Icons } from '@ohif/ui-next';

import type { ChatMessage } from '../../chat/types';
import { imageDataUrl } from '../../chat/types';

/**
 * One message bubble.
 *
 * Assistant text is rendered as plain text with paragraph breaks, not as
 * markdown: a model that answers with `**` or a table would otherwise produce
 * half-rendered markup inside a clinical report, and pulling a markdown renderer
 * into the extension bundle for that is not a trade worth making. Sentences keep
 * their line breaks, which is what a radiologist copies into a report anyway.
 */

const COPY_FEEDBACK_MS = 1500;

export default function ChatMessageBubble({ message }: { message: ChatMessage }) {
  const { t } = useTranslation('AI');
  const [copied, setCopied] = useState(false);
  const [showImages, setShowImages] = useState(false);
  const isUser = message.role === 'user';
  const images = message.images ?? [];

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(message.content);
      setCopied(true);
      setTimeout(() => setCopied(false), COPY_FEEDBACK_MS);
    } catch (error) {
      // Clipboard permission denied: nothing to report beyond the missing feedback.
    }
  };

  return (
    <div className={`flex flex-col gap-1 ${isUser ? 'items-end' : 'items-start'}`}>
      <div
        className={[
          'max-w-full rounded px-2 py-1.5 text-sm whitespace-pre-wrap break-words',
          isUser ? 'bg-primary/15 text-foreground' : 'bg-muted/60 text-foreground',
          message.status === 'error' ? 'border border-red-500/40' : '',
        ]
          .filter(Boolean)
          .join(' ')}
      >
        {message.content || (message.status === 'streaming' ? t('ChatThinking') : null)}
        {message.status === 'streaming' && message.content ? (
          <span className="bg-foreground ml-0.5 inline-block h-3 w-[2px] animate-pulse align-middle" />
        ) : null}
      </div>

      {message.status === 'error' && message.error ? (
        <div className="text-xs text-red-500">{message.error}</div>
      ) : null}

      {message.status === 'cancelled' ? (
        <div className="text-muted-foreground text-xs">{t('ChatStopped')}</div>
      ) : null}

      {images.length > 0 ? (
        <div className="flex flex-col gap-1">
          <Button
            variant="ghost"
            size="sm"
            className="text-muted-foreground h-auto px-0 text-xs"
            onClick={() => setShowImages(value => !value)}
          >
            {showImages ? <Icons.ChevronDown className="h-3 w-3" /> : <Icons.ChevronRight className="h-3 w-3" />}
            {t('ChatAttachedImages', { count: images.length })}
          </Button>
          {showImages ? (
            <div className="flex flex-wrap gap-1">
              {images.map(image => (
                <img
                  key={image.renderId}
                  src={imageDataUrl(image)}
                  alt={image.renderId}
                  title={`${image.renderId} · ${image.width}x${image.height}`}
                  className="border-input h-16 w-16 rounded border object-contain"
                />
              ))}
            </div>
          ) : null}
        </div>
      ) : null}

      {message.status === 'done' && !isUser && message.content ? (
        <Button
          variant="ghost"
          size="sm"
          className="text-muted-foreground h-auto px-0 text-xs"
          onClick={copy}
        >
          <Icons.clipboard className="h-3 w-3" />
          {copied ? t('CopiedToClipboard') : t('ChatCopyAnswer')}
        </Button>
      ) : null}
    </div>
  );
}
