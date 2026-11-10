import { AiChatService } from '../AiChatService';
import { StudyScopeError } from '../AiHarnessService';
import type { StudyScope } from '../patientScope';

/**
 * The chat reused one bundle across a conversation. That is the right cost
 * trade-off and the wrong privacy behaviour if the cache outlives the study it
 * was built from: the next patient's question would carry the previous
 * patient's pixels. These tests pin the invalidation rules.
 */

function scope(overrides: Partial<StudyScope> = {}): StudyScope {
  return {
    studyInstanceUID: 'study-a',
    source: 'hanging-protocol',
    patientKey: 'id:PATIENT_A',
    otherPatientStudies: [],
    otherStudies: [],
    warnings: [],
    ...overrides,
  };
}

function serviceWith(scopes: Array<StudyScope | undefined>) {
  const listeners: Array<() => void> = [];
  let index = 0;

  const harness = {
    resolveScope: () => scopes[Math.min(index, scopes.length - 1)],
    buildBundle: jest.fn(),
  };

  const servicesManager = {
    services: {
      aiHarnessService: harness,
      hangingProtocolService: {
        EVENTS: { PROTOCOL_CHANGED: 'event::hanging_protocol_changed' },
        subscribe: (_event: string, callback: () => void) => {
          listeners.push(callback);
          return { unsubscribe: jest.fn() };
        },
      },
    },
  };

  const service = new AiChatService(servicesManager as never);

  return {
    service,
    harness,
    /** Simulates the viewer moving to another study, then reading the next scope. */
    moveTo: () => {
      index += 1;
    },
    broadcast: () => listeners.forEach(listener => listener()),
    seedCache: (value: unknown) => {
      // The cache is private; seeding it through a build would need a whole
      // harness. Reaching in is honest here: the field is the subject of the test.
      (service as unknown as { cached?: unknown }).cached = value;
    },
    peekCache: () => (service as unknown as { cached?: unknown }).cached,
  };
}

describe('AiChatService context cache', () => {
  it('keeps the cached context while the study is unchanged', () => {
    const { service, seedCache, peekCache } = serviceWith([scope()]);
    const cached = { studyInstanceUID: 'study-a', patientKey: 'id:PATIENT_A' };

    seedCache(cached);
    service.syncContext();

    expect(peekCache()).toBe(cached);
  });

  it('drops the context when the study changes', () => {
    const { service, seedCache, peekCache, moveTo } = serviceWith([
      scope(),
      scope({ studyInstanceUID: 'study-b', patientKey: 'id:PATIENT_B' }),
    ]);

    seedCache({ studyInstanceUID: 'study-a', patientKey: 'id:PATIENT_A' });
    moveTo();
    service.syncContext();

    expect(peekCache()).toBeUndefined();
  });

  it('drops the context when the same study is re-read for another patient', () => {
    // A merged or re-hung study can keep the UID and change the patient; the
    // patient key must therefore be compared too.
    const { service, seedCache, peekCache, moveTo } = serviceWith([
      scope(),
      scope({ patientKey: 'id:PATIENT_B' }),
    ]);

    seedCache({ studyInstanceUID: 'study-a', patientKey: 'id:PATIENT_A' });
    moveTo();
    service.syncContext();

    expect(peekCache()).toBeUndefined();
  });

  it('drops the context when no study is active any more', () => {
    const { service, seedCache, peekCache, moveTo } = serviceWith([
      scope(),
      scope({ studyInstanceUID: undefined, problem: 'no-study' }),
    ]);

    seedCache({ studyInstanceUID: 'study-a', patientKey: 'id:PATIENT_A' });
    moveTo();
    service.syncContext();

    expect(peekCache()).toBeUndefined();
  });

  it('drops the context on the study-changed event', () => {
    const { service, seedCache, peekCache, broadcast } = serviceWith([scope()]);

    seedCache({ studyInstanceUID: 'study-a' });
    broadcast();

    expect(peekCache()).toBeUndefined();
  });
});

describe('StudyScopeError', () => {
  it('carries the code the panel translates', () => {
    const error = new StudyScopeError('mixed-patients');

    expect(error.code).toBe('mixed-patients');
    expect(error.message).toMatch(/more than one patient/i);
    expect(error).toBeInstanceOf(Error);
  });
});
