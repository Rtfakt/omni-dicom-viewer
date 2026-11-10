import { create } from 'zustand';

import type { ChatMessage, ChatTurnContext } from './types';

/**
 * The conversation as the panel renders it.
 *
 * Messages are kept in memory only: a study is a work session, and writing a
 * conversation containing findings to `localStorage` would outlive the study it
 * describes. Providers are persisted (they are configuration); messages are not
 * (they are patient data).
 *
 * Streaming updates replace the last message on every delta. That is a store
 * write per chunk, which zustand handles cheaply, and it keeps the panel a pure
 * function of state — no refs holding half the answer.
 */

export interface ChatState {
  messages: ChatMessage[];
  /** `true` while a request is in flight; the composer is disabled meanwhile. */
  isStreaming: boolean;
  /** Context of the last sent turn, shown above the composer. */
  lastContext?: ChatTurnContext;
  appendUserMessage: (message: Omit<ChatMessage, 'id' | 'createdAt'>) => string;
  appendAssistantMessage: (message: Omit<ChatMessage, 'id' | 'createdAt'>) => string;
  /** Appends streamed text to the message with this id. */
  appendToMessage: (id: string, delta: string) => void;
  finishMessage: (id: string, status: ChatMessage['status'], error?: string) => void;
  setContext: (messageId: string, context: ChatTurnContext) => void;
  setStreaming: (isStreaming: boolean) => void;
  clear: () => void;
}

let messageCounter = 0;

function nextMessageId(): string {
  messageCounter += 1;
  return `msg-${Date.now().toString(36)}-${messageCounter}`;
}

export const useChatStore = create<ChatState>(set => ({
  messages: [],
  isStreaming: false,

  appendUserMessage: message => {
    const id = nextMessageId();

    set(state => ({
      messages: [...state.messages, { ...message, id, createdAt: Date.now() }],
    }));

    return id;
  },

  appendAssistantMessage: message => {
    const id = nextMessageId();

    set(state => ({
      messages: [...state.messages, { ...message, id, createdAt: Date.now() }],
    }));

    return id;
  },

  appendToMessage: (id, delta) => {
    if (!delta) {
      return;
    }

    set(state => ({
      messages: state.messages.map(message =>
        message.id === id ? { ...message, content: message.content + delta } : message
      ),
    }));
  },

  finishMessage: (id, status, error) => {
    set(state => ({
      messages: state.messages.map(message =>
        message.id === id ? { ...message, status, error } : message
      ),
    }));
  },

  setContext: (messageId, context) => {
    set(state => ({
      messages: state.messages.map(message =>
        message.id === messageId ? { ...message, context } : message
      ),
      lastContext: context,
    }));
  },

  setStreaming: isStreaming => set({ isStreaming }),

  clear: () =>
    set({
      messages: [],
      isStreaming: false,
      lastContext: undefined,
    }),
}));

/**
 * The turns to replay, oldest first.
 *
 * Only finished exchanges are replayed: a half-streamed answer would make the
 * next request describe a sentence the model never finished. `maxTurns` counts
 * exchanges (a question plus its answer), so a limit of 6 sends 12 messages.
 */
export function selectTurnsForRequest(messages: ChatMessage[], maxTurns: number) {
  const usable = messages.filter(
    message =>
      // A cancelled or failed answer stays visible in the panel but must not be
      // replayed as if the model had said it.
      (message.role === 'user' || message.status === 'done') && message.content.trim()
  );

  const limit = Math.max(0, maxTurns);
  const maxMessages = limit === 0 ? 1 : limit * 2;

  return usable.slice(-maxMessages);
}
