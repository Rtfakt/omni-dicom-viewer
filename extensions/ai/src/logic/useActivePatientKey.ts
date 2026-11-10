import { useEffect, useState } from 'react';
import { useSystem } from '@ohif/core';

type ActiveStudy = {
  PatientID?: unknown;
  StudyInstanceUID?: string;
  series?: Array<{ instances?: Array<Record<string, unknown>> }>;
};

/** Patient ID wherever the study happens to carry it. */
function readPatientID(study: ActiveStudy | undefined): string | undefined {
  if (typeof study?.PatientID === 'string' && study.PatientID) {
    return study.PatientID;
  }

  // Locally opened studies are built from their instances, which are the only
  // place a patient ID is recorded for them.
  const firstInstance = study?.series?.flatMap(series => series.instances ?? [])[0];
  const instancePatientID = firstInstance?.PatientID;

  return typeof instancePatientID === 'string' && instancePatientID ? instancePatientID : undefined;
}

/**
 * Identifies the patient the viewer is reading right now.
 *
 * Selecting a patient re-runs the hanging protocol, which then announces the
 * study it hung through `PROTOCOL_CHANGED`. The patient ID is preferred over the
 * study UID, so opening another study of the same patient — which does hang a
 * different study — is not mistaken for a patient switch. Studies without a
 * patient ID fall back to their UID, which is still per-patient for our purposes.
 *
 * The same event fires for stage changes and layout restores; those keep the key
 * as it is.
 */
export function useActivePatientKey(): string | undefined {
  const { servicesManager } = useSystem();
  const hangingProtocolService = servicesManager?.services?.hangingProtocolService;

  const readPatientKey = (): string | undefined => {
    const activeStudy: ActiveStudy | undefined =
      hangingProtocolService?.getActiveProtocol?.()?.activeStudy;

    return (
      readPatientID(activeStudy) ||
      activeStudy?.StudyInstanceUID ||
      hangingProtocolService?.getState?.()?.activeStudyUID
    );
  };

  const [patientKey, setPatientKey] = useState<string | undefined>(readPatientKey);

  useEffect(() => {
    if (!hangingProtocolService) {
      return;
    }

    const { unsubscribe } = hangingProtocolService.subscribe(
      hangingProtocolService.EVENTS.PROTOCOL_CHANGED,
      ({ activeStudyUID }) => {
        // A stage change names no study, so there is no patient switch to report.
        if (!activeStudyUID) {
          return;
        }

        setPatientKey(readPatientKey());
      }
    );

    return () => {
      unsubscribe();
    };
  }, [hangingProtocolService]);

  return patientKey;
}
