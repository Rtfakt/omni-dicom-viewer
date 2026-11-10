import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { Button } from '@ohif/ui-next';

import {
  copyReportText,
  copyTextProtocol,
  protocolTypographyStyle,
  selectionToClipboard,
} from '../protocols/textProtocol';
import { DESCRIPTION_SHEET_COLLAPSED_HEIGHT, useDescriptionSheetStore } from '../stores';
import ProtocolText from './ProtocolText';

const COPY_FEEDBACK_MS = 1500;

const VIEWPORT_SHEET_ROOT_SELECTOR = '[data-viewport-sheet-root]';
const MAX_HEIGHT_RATIO = 0.5;

function clampHeight(height: number, containerHeight: number) {
  const maxHeight = Math.max(
    DESCRIPTION_SHEET_COLLAPSED_HEIGHT,
    containerHeight * MAX_HEIGHT_RATIO
  );

  return Math.min(Math.max(height, DESCRIPTION_SHEET_COLLAPSED_HEIGHT), maxHeight);
}

function findViewportSheetRoot() {
  const root = document.querySelector(VIEWPORT_SHEET_ROOT_SELECTOR);

  return root instanceof HTMLElement ? root : null;
}

export default function DescriptionSheet() {
  const { t } = useTranslation('AI');
  const isActive = useDescriptionSheetStore(state => state.isActive);
  const height = useDescriptionSheetStore(state => state.height);
  const text = useDescriptionSheetStore(state => state.text);
  const protocol = useDescriptionSheetStore(state => state.protocol);
  const setHeight = useDescriptionSheetStore(state => state.setHeight);
  const [root, setRoot] = useState<HTMLElement | null>(findViewportSheetRoot);
  const [containerHeight, setContainerHeight] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const [isCopied, setIsCopied] = useState(false);
  const copyResetRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const textContainerRef = useRef<HTMLDivElement | null>(null);
  const dragStateRef = useRef<{
    pointerId: number;
    startY: number;
    startHeight: number;
  } | null>(null);

  useEffect(() => {
    if (root) {
      return;
    }

    const existing = findViewportSheetRoot();
    if (existing) {
      setRoot(existing);
      return;
    }

    const observer = new MutationObserver(() => {
      const found = findViewportSheetRoot();
      if (found) {
        setRoot(found);
        observer.disconnect();
      }
    });

    observer.observe(document.body, { childList: true, subtree: true });

    return () => observer.disconnect();
  }, [root]);

  useEffect(() => {
    if (!root) {
      return;
    }

    const updateHeight = (nextContainerHeight: number) => {
      setContainerHeight(nextContainerHeight);
      const currentHeight = useDescriptionSheetStore.getState().height;
      const nextHeight = clampHeight(currentHeight, nextContainerHeight);

      if (nextHeight !== currentHeight) {
        setHeight(nextHeight);
      }
    };

    updateHeight(root.getBoundingClientRect().height);

    const observer = new ResizeObserver(entries => {
      updateHeight(entries[0]?.contentRect.height ?? 0);
    });

    observer.observe(root);

    return () => observer.disconnect();
  }, [root, setHeight]);

  const onPointerMove = useCallback(
    (event: PointerEvent) => {
      const dragState = dragStateRef.current;
      if (!dragState || event.pointerId !== dragState.pointerId || !root) {
        return;
      }

      const nextHeight = clampHeight(
        dragState.startHeight + (dragState.startY - event.clientY),
        root.getBoundingClientRect().height
      );

      setHeight(nextHeight);
    },
    [root, setHeight]
  );

  const stopDragging = useCallback(
    (event: PointerEvent) => {
      const dragState = dragStateRef.current;
      if (!dragState || event.pointerId !== dragState.pointerId) {
        return;
      }

      dragStateRef.current = null;
      setIsDragging(false);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', stopDragging);
      window.removeEventListener('pointercancel', stopDragging);
    },
    [onPointerMove]
  );

  useEffect(() => {
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', stopDragging);
      window.removeEventListener('pointercancel', stopDragging);
    };
  }, [onPointerMove, stopDragging]);

  useEffect(() => {
    return () => {
      if (copyResetRef.current) {
        clearTimeout(copyResetRef.current);
      }
    };
  }, []);

  /**
   * A manual select-and-copy inside the sheet would otherwise put the browser's
   * own HTML on the clipboard, which Word restyles on paste. Replacing the
   * flavours with the protocol markup keeps both ways of copying identical.
   */
  useEffect(() => {
    const container = textContainerRef.current;
    if (!container) {
      return;
    }

    const onCopy = (event: ClipboardEvent) => {
      if (!event.clipboardData) {
        return;
      }

      const payload = selectionToClipboard(container);
      if (!payload) {
        return;
      }

      event.clipboardData.setData('text/html', payload.html);
      event.clipboardData.setData('text/plain', payload.text);
      event.preventDefault();
    };

    container.addEventListener('copy', onCopy);

    return () => container.removeEventListener('copy', onCopy);
  }, [root, isActive]);

  const showCopiedFeedback = useCallback(() => {
    setIsCopied(true);

    if (copyResetRef.current) {
      clearTimeout(copyResetRef.current);
    }

    copyResetRef.current = setTimeout(() => {
      setIsCopied(false);
      copyResetRef.current = null;
    }, COPY_FEEDBACK_MS);
  }, []);

  const onCopyClick = useCallback(async () => {
    const { text: currentText, protocol: currentProtocol } = useDescriptionSheetStore.getState();

    try {
      if (currentProtocol) {
        await copyTextProtocol(currentProtocol);
      } else {
        await copyReportText(currentText);
      }
    } catch (error) {
      console.error('Failed to copy description to clipboard:', error);
      return;
    }

    showCopiedFeedback();
  }, [showCopiedFeedback]);

  const onGrabberPointerDown = (event: React.PointerEvent<HTMLButtonElement>) => {
    if (!root || event.button !== 0) {
      return;
    }

    event.preventDefault();
    dragStateRef.current = {
      pointerId: event.pointerId,
      startY: event.clientY,
      startHeight: height,
    };
    setIsDragging(true);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', stopDragging);
    window.addEventListener('pointercancel', stopDragging);
  };

  if (!isActive || !root) {
    return null;
  }

  const sheetHeight = clampHeight(height, containerHeight);
  const isExpanded = sheetHeight > DESCRIPTION_SHEET_COLLAPSED_HEIGHT;

  return createPortal(
    <div
      className="border-input bg-background absolute inset-x-0 bottom-0 z-20 flex flex-col overflow-hidden border-t shadow-[0_-8px_24px_rgba(0,0,0,0.24)]"
      style={{
        height: sheetHeight,
        transition: isDragging ? 'none' : 'height 200ms ease-out',
      }}
    >
      <div className="relative h-7 w-full shrink-0">
        <button
          type="button"
          className="flex h-full w-full cursor-ns-resize touch-none items-center justify-center"
          aria-label={t('DescriptionSheetGrabber')}
          aria-expanded={isExpanded}
          onPointerDown={onGrabberPointerDown}
        >
          <span className="bg-muted-foreground/50 h-1 w-10 rounded-full" />
        </button>
        <Button
          variant="ghost"
          size="sm"
          className="absolute right-2 top-1/2 -translate-y-1/2 text-xs"
          onPointerDown={event => event.stopPropagation()}
          onClick={onCopyClick}
        >
          {isCopied ? t('CopiedToClipboard') : t('CopyToClipboard')}
        </Button>
      </div>
      <div
        ref={textContainerRef}
        className="text-foreground min-h-0 flex-1 overflow-auto px-4 pb-3"
        style={protocolTypographyStyle}
      >
        {protocol ? (
          <ProtocolText protocol={protocol} />
        ) : (
          <p style={{ margin: 0, textAlign: 'left', whiteSpace: 'pre-wrap' }}>{text}</p>
        )}
      </div>
    </div>,
    root
  );
}
