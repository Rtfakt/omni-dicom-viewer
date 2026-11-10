import { ROUTERAI_MODELS, ROUTERAI_PRESET_ID } from '../providers';
import { STORAGE_KEY } from '../useModelProviderStore';

/**
 * The store reads `localStorage` at import time, so each case resets the module
 * registry and re-imports it: the alternative — a mutable seed argument — would
 * be test-only surface on production code.
 */
function loadStore(storage?: Record<string, string>) {
  jest.resetModules();
  localStorage.clear();

  if (storage) {
    Object.entries(storage).forEach(([key, value]) => localStorage.setItem(key, value));
  }

  // eslint-disable-next-line @typescript-eslint/no-var-requires
  return require('../useModelProviderStore');
}

function savedRecord(version: number, providers: unknown[], activeProviderId?: string) {
  return { [STORAGE_KEY]: JSON.stringify({ version, providers, activeProviderId }) };
}

const CUSTOM_ENDPOINT = {
  id: 'mine',
  label: 'Hospital gateway',
  presetId: 'custom',
  protocol: 'openai',
  baseUrl: 'https://gateway.example/v1',
  apiKey: 'k',
  model: 'house-model',
  imageSidePx: 1024,
  maxImages: 2,
  supportsImages: true,
  maxResponseTokens: 1024,
  maxTurns: 4,
};

describe('provider store seeding', () => {
  it('starts a fresh profile on the RouterAI endpoint with all four models', () => {
    const { useModelProviderStore } = loadStore();
    const { providers, activeProviderId } = useModelProviderStore.getState();

    expect(providers).toHaveLength(1);
    expect(providers[0].presetId).toBe(ROUTERAI_PRESET_ID);
    expect(providers[0].baseUrl).toBe('https://routerai.ru/api/v1');
    expect(providers[0].supportsImages).toBe(true);
    expect(activeProviderId).toBe(providers[0].id);

    // The key has to be typed, but the model is a real catalog id from the start.
    expect(providers[0].apiKey).toBe('');
    expect(ROUTERAI_MODELS.map(model => model.id)).toContain(providers[0].model);
  });

  it('persists the seed, so a refresh reads it instead of re-creating it', () => {
    loadStore();

    const raw = localStorage.getItem(STORAGE_KEY);
    expect(raw).toBeTruthy();

    const stored = JSON.parse(raw as string);
    expect(stored.providers).toHaveLength(1);

    // A second boot reads what the first one wrote: same id, not a new record.
    const { useModelProviderStore } = loadStore({ [STORAGE_KEY]: raw as string });
    expect(useModelProviderStore.getState().providers[0].id).toBe(stored.providers[0].id);
  });

  it('respects a profile where the user removed every endpoint', () => {
    const { useModelProviderStore } = loadStore(savedRecord(2, []));

    expect(useModelProviderStore.getState().providers).toEqual([]);
  });

  it('keeps a custom endpoint and appends RouterAI to an older profile once', () => {
    const { useModelProviderStore } = loadStore(savedRecord(1, [CUSTOM_ENDPOINT], 'mine'));
    const { providers, activeProviderId } = useModelProviderStore.getState();

    expect(providers.map(provider => provider.id)).toEqual(['mine', 'routerai-default']);
    // The migration must not steal the selection from the endpoint in use.
    expect(activeProviderId).toBe('mine');
    // Existing settings survive the migration untouched.
    expect(providers[0].baseUrl).toBe('https://gateway.example/v1');
    expect(providers[0].model).toBe('house-model');

    // Written back at the current version: a reload must not append it again.
    const persisted = JSON.parse(localStorage.getItem(STORAGE_KEY) as string);
    expect(persisted.version).toBe(2);

    const reloaded = loadStore({ [STORAGE_KEY]: JSON.stringify(persisted) });
    expect(
      reloaded.useModelProviderStore
        .getState()
        .providers.filter(provider => provider.presetId === ROUTERAI_PRESET_ID)
    ).toHaveLength(1);
  });

  it('does not duplicate RouterAI when one is already configured', () => {
    const { useModelProviderStore } = loadStore(savedRecord(1, [CUSTOM_ENDPOINT]));
    const seeded = useModelProviderStore.getState().providers;
    const routerAi = seeded.find(provider => provider.presetId === ROUTERAI_PRESET_ID);

    // Simulate a user who edited the seeded endpoint and re-saved at the old
    // version: migration must recognise it by preset, not by id.
    const edited = { ...routerAi, id: 'edited-by-user', label: 'RouterAI (mine)' };
    const { useModelProviderStore: reloaded } = loadStore(savedRecord(1, [edited]));

    expect(
      reloaded.getState().providers.filter(provider => provider.presetId === ROUTERAI_PRESET_ID)
    ).toHaveLength(1);
  });
});
