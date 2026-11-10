import { createElement } from 'react';
import { act, render } from '@testing-library/react';
import { useSystem } from '@ohif/core';

import { useActivePatientKey } from './useActivePatientKey';

type Listener = (args: { activeStudyUID?: string }) => void;

jest.mock('@ohif/core', () => ({ useSystem: jest.fn() }));

const mockedUseSystem = useSystem as jest.MockedFunction<typeof useSystem>;

const createHangingProtocolService = (activeStudy?: Record<string, unknown>) => {
  const listeners: Listener[] = [];
  let currentStudy = activeStudy;

  return {
    EVENTS: { PROTOCOL_CHANGED: 'event::hanging_protocol_changed' },
    getActiveProtocol: () => ({ activeStudy: currentStudy }),
    getState: () => ({ activeStudyUID: currentStudy?.StudyInstanceUID }),
    subscribe: (_eventName: string, callback: Listener) => {
      listeners.push(callback);
      return { unsubscribe: jest.fn() };
    },
    /** What the viewer broadcasts when it hangs a study or changes a stage. */
    broadcast: (nextStudy?: Record<string, unknown>) => {
      currentStudy = nextStudy;
      act(() =>
        listeners.forEach(listener =>
          listener({ activeStudyUID: nextStudy?.StudyInstanceUID as string | undefined })
        )
      );
    },
  };
};

/** Renders the hook and exposes its latest return value. */
const readKey = (hangingProtocolService = createHangingProtocolService()) => {
  mockedUseSystem.mockReturnValue({
    servicesManager: { services: { hangingProtocolService } },
  } as never);

  const result: { current: string | undefined } = { current: undefined };

  function Probe() {
    result.current = useActivePatientKey();
    return null;
  }

  const view = render(createElement(Probe));

  return { result, view, hangingProtocolService };
};

describe('useActivePatientKey', () => {
  it('is empty until a study is hung', () => {
    const { result } = readKey();

    expect(result.current).toBeUndefined();
  });

  it('uses the study patient ID', () => {
    const { result } = readKey(
      createHangingProtocolService({
        PatientID: 'PATIENT_A',
        StudyInstanceUID: '1.2.3.study.a',
      })
    );

    expect(result.current).toBe('PATIENT_A');
  });

  it('finds the patient ID recorded on the study instances', () => {
    // Locally opened studies carry the patient on their instances only.
    const { result } = readKey(
      createHangingProtocolService({
        StudyInstanceUID: '1.2.3.study.a',
        series: [{ instances: [{ PatientID: 'PATIENT_A' }] }],
      })
    );

    expect(result.current).toBe('PATIENT_A');
  });

  it('falls back to the study UID when the study has no patient ID', () => {
    const { result } = readKey(createHangingProtocolService({ StudyInstanceUID: '1.2.3.study.a' }));

    expect(result.current).toBe('1.2.3.study.a');
  });

  it('does not change on a stage change that names no study', () => {
    const { result, hangingProtocolService } = readKey(
      createHangingProtocolService({
        PatientID: 'PATIENT_A',
        StudyInstanceUID: '1.2.3.study.a',
      })
    );

    hangingProtocolService.broadcast(undefined);

    expect(result.current).toBe('PATIENT_A');
  });

  it('follows the viewer to the next patient', () => {
    const { result, hangingProtocolService } = readKey(
      createHangingProtocolService({
        PatientID: 'PATIENT_A',
        StudyInstanceUID: '1.2.3.study.a',
      })
    );

    hangingProtocolService.broadcast({
      PatientID: 'PATIENT_B',
      StudyInstanceUID: '1.2.3.study.b',
    });

    expect(result.current).toBe('PATIENT_B');
  });
});
