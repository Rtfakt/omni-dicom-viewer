import type { ReactNode } from 'react';

import { MODALITY_PROFILE_IDS } from '../logic/modalityProfiles';
import ClassicConstructorPanel from './classic/ClassicConstructorPanel';
import { getModalityProfile } from './modalityProfilePanels';

jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

// The panel only reads the hanging protocol service; @ohif/core would drag the
// whole viewer runtime (and cornerstone) into this test.
jest.mock('@ohif/core', () => ({ useSystem: () => ({ servicesManager: { services: {} } }) }));

// Every component here is a leaf: the test never renders, it only checks which
// constructor a profile points at, so stubs are enough.
jest.mock('@ohif/ui-next', () => {
  const React = require('react');
  const Stub = ({ children }: { children?: ReactNode }) =>
    React.createElement('div', null, children);

  return new Proxy(
    { Icons: new Proxy({}, { get: () => Stub }) },
    { get: (target, property) => (property in target ? target[property] : Stub) }
  );
});

describe('modality profile constructors', () => {
  it('builds an X-ray report with the study constructor, not the AI harness', () => {
    const { Panel } = getModalityProfile(MODALITY_PROFILE_IDS.XRAY).constructor;

    // A radiograph is read by body region like a classic study. Pointing this
    // slot at the export harness is the bug this test guards against: the
    // constructor must not require a model, a profile or a bundle.
    expect(Panel).toBe(ClassicConstructorPanel);
  });

  it('keeps the classic profile on the same study constructor', () => {
    const { Panel } = getModalityProfile(MODALITY_PROFILE_IDS.CLASSIC).constructor;

    expect(Panel).toBe(ClassicConstructorPanel);
  });
});
