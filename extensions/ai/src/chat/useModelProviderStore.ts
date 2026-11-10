import { create } from 'zustand';

import {
  createProviderId,
  normalizeProvider,
  providerFromPreset,
  ROUTERAI_PRESET_ID,
  type ProviderPreset,
} from './providers';
import type { ChatProvider } from './types';

/**
 * Which model endpoints the viewer knows about.
 *
 * The records — base URL, model name, API key — live in `localStorage`, because
 * a radiologist configuring an endpoint does not expect to retype it after a
 * refresh, and the viewer has no server-side settings store it may write to.
 * The key is stored on this machine only; the panel says so next to the field.
 *
 * Nothing in here talks to the network: connection testing is the service's job,
 * so this store stays testable without `fetch`.
 */

const STORAGE_KEY = 'ohif-ai-chat-providers';
// Bumped to 2 when the RouterAI endpoint joined the presets: records saved with
// 1 get it appended once (see `migrateProviders`), records saved with 2 do not.
const STORAGE_VERSION = 2;

export interface StoredProviders {
  version: number;
  providers: ChatProvider[];
  activeProviderId?: string;
}

type ModelProviderStore = {
  providers: ChatProvider[];
  activeProviderId?: string;
  /** Set when the saved state could not be read; the panel surfaces it once. */
  loadError?: string;
  setActiveProvider: (id: string) => void;
  addProvider: (presetId: string) => string;
  updateProvider: (id: string, patch: Partial<ChatProvider>) => void;
  removeProvider: (id: string) => void;
  replaceAll: (providers: ChatProvider[]) => void;
};

function readStorage(): StoredProviders | undefined {
  if (typeof localStorage === 'undefined') {
    return undefined;
  }

  try {
    const raw = localStorage.getItem(STORAGE_KEY);

    if (!raw) {
      return undefined;
    }

    const parsed = JSON.parse(raw) as StoredProviders;

    if (!parsed || !Array.isArray(parsed.providers)) {
      return undefined;
    }

    return parsed;
  } catch (error) {
    // Corrupted JSON must not brick the panel; the caller reports it and starts
    // from an empty list.
    return { version: STORAGE_VERSION, providers: [] };
  }
}

function persist(state: Pick<StoredProviders, 'providers' | 'activeProviderId'>): void {
  if (typeof localStorage === 'undefined') {
    return;
  }

  try {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        version: STORAGE_VERSION,
        providers: state.providers,
        activeProviderId: state.activeProviderId,
      })
    );
  } catch (error) {
    // Quota or privacy mode: the session keeps working, only persistence is lost.
  }
}

/**
 * The RouterAI endpoint prepared on first run.
 *
 * The four vision models this deployment is built around live here, so the chat
 * tab offers them without the operator first adding an endpoint. The record has
 * no key yet — the panel then says "API key is empty" instead of pretending a
 * model is ready.
 */
const SEED_PROVIDER_ID = 'routerai-default';

function seedProviders(): ChatProvider[] {
  return [providerFromPreset(ROUTERAI_PRESET_ID, SEED_PROVIDER_ID)];
}

/**
 * Adds the RouterAI endpoint to a profile saved before it existed.
 *
 * Without this, only a fresh browser profile would ever see the four models:
 * everyone who had already opened the chat keeps their old list, and the only
 * way to the new endpoint would be to add it by hand. The migration runs once
 * per `STORAGE_VERSION` bump and is skipped when the user already has a RouterAI
 * endpoint or has deliberately removed every endpoint.
 */
function migrateProviders(stored: StoredProviders): ChatProvider[] {
  const providers = stored.providers
    .filter(provider => provider && typeof provider === 'object')
    .map(provider => normalizeProvider(provider));

  if (stored.version >= STORAGE_VERSION || providers.length === 0) {
    return providers;
  }

  if (providers.some(provider => provider.presetId === ROUTERAI_PRESET_ID)) {
    return providers;
  }

  return [...providers, providerFromPreset(ROUTERAI_PRESET_ID, SEED_PROVIDER_ID)];
}

function initialProviders(): StoredProviders {
  const stored = readStorage();

  if (!stored) {
    const providers = seedProviders();

    persist({ providers, activeProviderId: providers[0]?.id });
    return { version: STORAGE_VERSION, providers, activeProviderId: providers[0]?.id };
  }

  // An empty list is a decision, not a missing value: re-seeding would fight the
  // user's own removal on every refresh.
  const providers = migrateProviders(stored);
  const migrated = providers.length !== stored.providers.length || stored.version < STORAGE_VERSION;

  const activeProviderId = providers.some(provider => provider.id === stored.activeProviderId)
    ? stored.activeProviderId
    : providers[0]?.id;

  if (migrated) {
    persist({ providers, activeProviderId });
  }

  return { version: STORAGE_VERSION, providers, activeProviderId };
}

const initial = initialProviders();

export const useModelProviderStore = create<ModelProviderStore>((set, get) => ({
  providers: initial.providers,
  activeProviderId: initial.activeProviderId,

  setActiveProvider: id => {
    if (!get().providers.some(provider => provider.id === id)) {
      return;
    }

    set(state => {
      persist({ providers: state.providers, activeProviderId: id });
      return { activeProviderId: id };
    });
  },

  addProvider: presetId => {
    const id = createProviderId();
    const provider = providerFromPreset(presetId, id);

    set(state => {
      const providers = [...state.providers, provider];
      // The first provider added becomes active: the user pressed "add" to use it.
      const activeProviderId = state.activeProviderId ?? id;
      persist({ providers, activeProviderId });
      return { providers, activeProviderId };
    });

    return id;
  },

  updateProvider: (id, patch) => {
    set(state => {
      const providers = state.providers.map(provider =>
        provider.id === id ? normalizeProvider({ ...provider, ...patch, id }) : provider
      );

      persist({ providers, activeProviderId: state.activeProviderId });
      return { providers };
    });
  },

  removeProvider: id => {
    set(state => {
      const providers = state.providers.filter(provider => provider.id !== id);
      const activeProviderId =
        state.activeProviderId === id ? providers[0]?.id : state.activeProviderId;

      persist({ providers, activeProviderId });
      return { providers, activeProviderId };
    });
  },

  replaceAll: providers => {
    const normalized = providers.map(provider => normalizeProvider(provider));

    set(() => {
      const activeProviderId = normalized[0]?.id;
      persist({ providers: normalized, activeProviderId });
      return { providers: normalized, activeProviderId };
    });
  },
}));

export function getActiveProvider(): ChatProvider | undefined {
  const { providers, activeProviderId } = useModelProviderStore.getState();
  return providers.find(provider => provider.id === activeProviderId) ?? providers[0];
}

export type { ProviderPreset };
export { STORAGE_KEY };
