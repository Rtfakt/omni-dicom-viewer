import { useEffect, useState } from 'react';

import type { AiHarnessService } from '../services/AiHarnessService';
import type { StudyScope } from '../services/patientScope';

/**
 * The patient/study boundary the next request would use.
 *
 * The chat and the export panel both have to state it before a send, not after:
 * the reader is entitled to know which patient's pixels are about to leave the
 * machine. It is read from the harness each time the viewer changes what is hung
 * or displayed, and recomputed on those events rather than on a timer.
 */
export function useStudyScope(
  servicesManager: withAppTypes['servicesManager'] | undefined
): StudyScope | undefined {
  const harness = (servicesManager?.services as unknown as Record<string, unknown>)
    ?.aiHarnessService as AiHarnessService | undefined;

  const [scope, setScope] = useState<StudyScope | undefined>(() => safeScope(harness));

  useEffect(() => {
    if (!harness) {
      return;
    }

    const refresh = () => setScope(safeScope(harness));
    const unsubscriptions: Array<() => void> = [];

    const hangingProtocolService = servicesManager?.services?.hangingProtocolService;

    if (hangingProtocolService?.EVENTS?.PROTOCOL_CHANGED) {
      const { unsubscribe } = hangingProtocolService.subscribe(
        hangingProtocolService.EVENTS.PROTOCOL_CHANGED,
        refresh
      );
      unsubscriptions.push(unsubscribe);
    }

    // A layout change can bring another study into the grid without re-hanging
    // the protocol, and that is precisely when the boundary moves.
    const viewportGridService = servicesManager?.services?.viewportGridService;

    if (viewportGridService?.EVENTS?.GRID_STATE_CHANGED) {
      const { unsubscribe } = viewportGridService.subscribe(
        viewportGridService.EVENTS.GRID_STATE_CHANGED,
        refresh
      );
      unsubscriptions.push(unsubscribe);
    }

    refresh();

    return () => {
      unsubscriptions.forEach(unsubscribe => unsubscribe());
    };
  }, [harness, servicesManager]);

  return scope;
}

/**
 * `resolveScope` reads the viewport grid, which is not implemented during the
 * first render of the app shell. A scope that cannot be read yet is not an error:
 * it is simply unknown, and the panel says so.
 */
function safeScope(harness: AiHarnessService | undefined): StudyScope | undefined {
  try {
    return harness?.resolveScope?.();
  } catch (error) {
    return undefined;
  }
}
