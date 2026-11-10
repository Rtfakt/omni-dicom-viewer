import type { RawInstance } from '../harness/schema/rawInstance';

/**
 * Which patient's study may leave the machine.
 *
 * A viewer can hold several patients at once: a study list loads a priors
 * chain, a comparison layout hangs two studies, and a reader can switch
 * patients without reloading the page. The harness used to answer "what is the
 * active study" with the first UID the metadata store happened to hold, which is
 * fine for a demo and wrong for anything that sends pixels to a third party.
 *
 * The rule implemented here is narrow on purpose: **one study, one patient**.
 * The study is chosen from evidence in order of authority, and everything that
 * is not that study is excluded from the bundle — not sorted, not hidden, not
 * "probably fine".
 *
 *  1. the study the hanging protocol hung (the study the reader opened);
 *  2. the only study the viewport grid displays;
 *  3. the only study in the metadata store.
 *
 * When (1) and (2) disagree, the hung study wins and the disagreement is
 * reported: a viewport can show a prior while the active study is the new one,
 * and only the hanging protocol knows which is which.
 *
 * When nothing names a single study, the build is refused rather than falling
 * back to "the first one" — that fallback is how the wrong patient gets sent.
 *
 * The functions are pure: the service reads the viewer, this file decides.
 */

export type ScopeSource = 'hanging-protocol' | 'viewport' | 'single-study';

export type ScopeProblem = 'no-study' | 'ambiguous-study';

export interface ScopeEvidence {
  /** Study UID from the hanging protocol, when the protocol names one. */
  hangingProtocolStudyUID?: string;
  /** Studies currently displayed in the viewport grid. */
  viewportStudyUIDs?: string[];
  /** Studies the metadata store knows about. */
  storedStudyUIDs?: string[];
  /** Patient identity per study, as far as DICOM declares it. */
  patientKeyByStudy?: Record<string, string | undefined>;
}

export interface StudyScope {
  studyInstanceUID?: string;
  source?: ScopeSource;
  /** Set when no single study could be identified; the caller refuses to build. */
  problem?: ScopeProblem;
  /**
   * Patient key of the scope. `undefined` when DICOM declares no patient
   * identity: the study itself is then the patient boundary.
   */
  patientKey?: string;
  /** Studies of other patients that are also on screen. Never sent. */
  otherPatientStudies: string[];
  /** Studies of the same patient that are on screen but not the active one. */
  otherStudies: string[];
  warnings: string[];
}

/**
 * The patient boundary of a study.
 *
 * `PatientID` is the DICOM way to say "same person"; `PatientName` is the
 * fallback for datasets whose ID was stripped; `undefined` means DICOM does not
 * say, and the study UID is then the boundary (within one study DICOM guarantees
 * a single patient). Empty strings are absent, not identities: anonymizers leave
 * them behind, and `id:` for two anonymous patients would otherwise compare equal.
 */
export function patientKeyOf(source: {
  PatientID?: unknown;
  PatientName?: unknown;
} | undefined): string | undefined {
  const id = readText(source?.PatientID);

  if (id) {
    return `id:${id}`;
  }

  const name = normalizePersonName(readText(source?.PatientName));

  return name ? `name:${name}` : undefined;
}

/**
 * A person name stripped down to what identifies a person.
 *
 * DICOM separates components with `^` and component groups with `=`, and the
 * same person can be written with or without either. Turning both into single
 * spaces makes two spellings of one name compare equal — which is the only
 * question this key is asked.
 */
function normalizePersonName(value: string): string {
  return value
    .split('=')[0]
    .replace(/\^/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase();
}

export function resolveStudyScope(evidence: ScopeEvidence): StudyScope {
  const stored = unique(evidence.storedStudyUIDs ?? []);
  const viewport = unique(evidence.viewportStudyUIDs ?? []);
  const patientKeyByStudy = evidence.patientKeyByStudy ?? {};
  const warned: string[] = [];

  const hung = evidence.hangingProtocolStudyUID;
  const chosen = pickStudy(hung, viewport, stored);

  if (!chosen) {
    const problem: ScopeProblem = stored.length > 1 || viewport.length > 1 ? 'ambiguous-study' : 'no-study';

    return {
      problem,
      otherPatientStudies: [],
      otherStudies: [],
      warnings:
        problem === 'ambiguous-study'
          ? [
              `${Math.max(stored.length, viewport.length)} studies are loaded and none is active: open the study to send`,
            ]
          : [],
    };
  }

  const source: ScopeSource =
    chosen === hung ? 'hanging-protocol' : viewport.includes(chosen) ? 'viewport' : 'single-study';

  const chosenPatientKey = patientKeyByStudy[chosen];

  // What else is on screen. A prior of the same patient is a normal comparison
  // layout; a different patient in the grid is the case this module exists for.
  const onScreen = unique([...viewport, ...(hung ? [hung] : [])]).filter(study => study !== chosen);

  const otherPatientStudies = onScreen.filter(
    study =>
      chosenPatientKey !== undefined &&
      patientKeyByStudy[study] !== undefined &&
      patientKeyByStudy[study] !== chosenPatientKey
  );

  const otherStudies = onScreen.filter(study => !otherPatientStudies.includes(study));

  if (otherPatientStudies.length) {
    warned.push(
      `the viewer also shows ${otherPatientStudies.length} study(ies) of another patient: only the selected study is sent`
    );
  }

  if (
    hung &&
    viewport.length &&
    !viewport.includes(hung) &&
    source === 'hanging-protocol'
  ) {
    warned.push(
      'the displayed study is not the active study: the active study is the one sent'
    );
  }

  if (!chosenPatientKey) {
    warned.push(
      'patient identity is not declared in DICOM (no PatientID or PatientName): the study UID is used as the patient boundary'
    );
  }

  return {
    studyInstanceUID: chosen,
    source,
    patientKey: chosenPatientKey,
    otherPatientStudies,
    otherStudies,
    warnings: warned,
  };
}

function pickStudy(hung: string | undefined, viewport: string[], stored: string[]): string | undefined {
  // The hanging protocol names the study the route asked for; trust it even when
  // the metadata store has not listed it yet (a lazy-loaded local study).
  if (hung) {
    return hung;
  }

  if (viewport.length === 1) {
    return viewport[0];
  }

  if (stored.length === 1) {
    return stored[0];
  }

  return undefined;
}

export interface PatientIdentity {
  studyInstanceUID: string;
  patientKey?: string;
}

export type InstanceDropReason = 'other-study' | 'other-patient';

export interface DroppedInstance {
  sopInstanceUID: string;
  reason: InstanceDropReason;
}

export interface ScopeFilterResult {
  kept: RawInstance[];
  dropped: DroppedInstance[];
  warnings: string[];
  /**
   * `true` when the kept instances themselves name more than one patient. The
   * caller treats it as a refusal: a study whose instances disagree about the
   * patient cannot be sent as "one patient".
   */
  mixedPatients: boolean;
}

/**
 * Keeps the instances that belong to one patient's one study.
 *
 * The metadata store is keyed by study, so in theory everything it returns for a
 * study is already the right patient. In practice the collection path also
 * consults display sets and cached image ids, and a stale or merged store can
 * answer with an instance from elsewhere; the filter makes the guarantee local
 * instead of assuming it holds upstream.
 *
 * Instances that declare no patient ID are kept: DICOM allows a dataset to omit
 * it, and dropping them would silently thin out a legitimate study. Instances
 * that declare a *different* patient are dropped and reported.
 */
export function scopeInstancesToPatient(
  instances: RawInstance[],
  identity: PatientIdentity
): ScopeFilterResult {
  const kept: RawInstance[] = [];
  const dropped: DroppedInstance[] = [];
  const declaredInKept = new Set<string>();

  instances.forEach(instance => {
    if (instance.studyInstanceUID && instance.studyInstanceUID !== identity.studyInstanceUID) {
      dropped.push({ sopInstanceUID: instance.sopInstanceUID, reason: 'other-study' });
      return;
    }

    const instancePatientKey = patientKeyOf(instance.tags as Record<string, unknown>);

    if (identity.patientKey && instancePatientKey && instancePatientKey !== identity.patientKey) {
      dropped.push({ sopInstanceUID: instance.sopInstanceUID, reason: 'other-patient' });
      return;
    }

    if (instancePatientKey) {
      declaredInKept.add(instancePatientKey);
    }

    kept.push(instance);
  });

  const warnings: string[] = [];

  if (dropped.length) {
    const studies = dropped.filter(item => item.reason === 'other-study').length;
    const patients = dropped.length - studies;

    warnings.push(
      `excluded ${dropped.length} instance(s) outside the selected scope` +
        (studies ? ` (${studies} from another study` : ' (') +
        (patients ? `${studies ? ', ' : ''}${patients} from another patient)` : ')')
    );
  }

  const mixedPatients = declaredInKept.size > 1;

  if (mixedPatients) {
    warnings.push(
      'the study declares more than one patient across its instances: it cannot be sent as one patient'
    );
  }

  return { kept, dropped, warnings, mixedPatients };
}

function readText(value: unknown): string {
  if (typeof value === 'string') {
    return value.trim();
  }

  if (value && typeof value === 'object') {
    const components = value as Record<string, unknown>;

    if (typeof components.Alphabetic === 'string') {
      return components.Alphabetic.trim();
    }
  }

  return '';
}

function unique(values: string[]): string[] {
  return Array.from(new Set(values.filter(Boolean)));
}
