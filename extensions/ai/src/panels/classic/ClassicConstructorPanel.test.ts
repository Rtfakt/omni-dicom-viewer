import { act, createElement } from 'react';
import { render } from '@testing-library/react';
import { useSystem } from '@ohif/core';

import { useDescriptionSheetStore } from '../../stores';
import ClassicConstructorPanel from './ClassicConstructorPanel';

type ProtocolChangedArgs = { activeStudyUID?: string };

const PATIENT_A = { PatientID: 'PATIENT_A', StudyInstanceUID: '1.2.3.study.a' };
const PATIENT_A_PRIOR = { PatientID: 'PATIENT_A', StudyInstanceUID: '1.2.3.study.a.prior' };
const PATIENT_B = { PatientID: 'PATIENT_B', StudyInstanceUID: '1.2.3.study.b' };

jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

// `@ohif/core` drags the whole app runtime in; the panel only reads `useSystem`.
jest.mock('@ohif/core', () => ({ useSystem: jest.fn() }));

// Only the arrow icon, the back button and the toggles a region constructor
// draws matter here; ui-next would otherwise pull in the design system (and
// cornerstone with it). The toggle group mock mirrors the radix contract the
// panel relies on: `value` holds the pressed items, `onValueChange` reports the
// next list, and single/multiple are told apart.
jest.mock('@ohif/ui-next', () => {
  const ReactMock = require('react');

  const ToggleGroup = ({ type, value, onValueChange, children }) => {
    const isSingle = type === 'single';
    const pressed = isSingle ? (value ? [value] : []) : (value ?? []);

    return ReactMock.createElement(
      'div',
      { 'data-toggle-type': type },
      ReactMock.Children.map(children, child =>
        ReactMock.cloneElement(child, {
          __pressed: pressed.includes(child.props.value),
          __toggle: next => {
            const values = isSingle
              ? [next]
              : pressed.includes(next)
                ? pressed.filter(item => item !== next)
                : [...pressed, next];

            onValueChange(isSingle ? (values[0] ?? '') : values);
          },
        })
      )
    );
  };

  const ToggleGroupItem = ({ value, __pressed, __toggle, children, ...props }) => {
    const { ['aria-label']: ariaLabel } = props;

    return ReactMock.createElement(
      'button',
      {
        'aria-label': ariaLabel ?? value,
        'aria-pressed': __pressed,
        onClick: () => __toggle(value),
      },
      children
    );
  };

  // Radix Switch exposes `checked` and reports the next value; the test drives
  // it the same way a reader does, through aria-checked and a click.
  const Switch = ({ checked, onCheckedChange, 'aria-label': ariaLabel }) =>
    ReactMock.createElement('button', {
      role: 'switch',
      'aria-label': ariaLabel,
      'aria-checked': Boolean(checked),
      onClick: () => onCheckedChange(!checked),
    });

  return {
    Icons: { ArrowLeftBold: () => ReactMock.createElement('svg') },
    Button: ({ children, onClick, disabled }) =>
      ReactMock.createElement('button', { onClick, disabled }, children),
    Switch,
    ToggleGroup,
    ToggleGroupItem,
  };
});

const mockedUseSystem = useSystem as jest.MockedFunction<typeof useSystem>;

/**
 * Stands in for the hanging protocol service, which is where the viewer
 * announces the study — and so the patient — it has just hung.
 */
const createHangingProtocolService = (
  activeStudy?: ProtocolChangedArgs & Record<string, unknown>
) => {
  const listeners: ((args: ProtocolChangedArgs) => void)[] = [];
  let currentStudy = activeStudy;

  return {
    EVENTS: { PROTOCOL_CHANGED: 'event::hanging_protocol_changed' },
    getState: () => ({ activeStudyUID: currentStudy?.StudyInstanceUID }),
    getActiveProtocol: () => ({ activeStudy: currentStudy }),
    subscribe: (_eventName: string, callback: (args: ProtocolChangedArgs) => void) => {
      listeners.push(callback);
      return { unsubscribe: jest.fn() };
    },
    /** What the viewer broadcasts when it hangs a study or changes a stage. */
    broadcast: (nextStudy?: ProtocolChangedArgs & Record<string, unknown>) => {
      currentStudy = nextStudy;
      act(() =>
        listeners.forEach(listener =>
          listener({ activeStudyUID: nextStudy?.StudyInstanceUID as string | undefined })
        )
      );
    },
  };
};

const renderPanel = (hangingProtocolService = createHangingProtocolService(PATIENT_A)) => {
  mockedUseSystem.mockReturnValue({
    servicesManager: { services: { hangingProtocolService } },
  } as never);

  return {
    hangingProtocolService,
    ...render(createElement(ClassicConstructorPanel)),
  };
};

const pickLungs = (getByLabelText: (label: string) => HTMLElement) =>
  act(() => getByLabelText('RegionLungs').click());

const pickKnee = (getByLabelText: (label: string) => HTMLElement, side = 'SideRight') =>
  act(() => getByLabelText(`RegionKnee — ${side}`).click());

const sideButton = (getByLabelText: (label: string) => HTMLElement, side: string) =>
  getByLabelText(side);

const pickSinuses = (getByLabelText: (label: string) => HTMLElement) =>
  act(() => getByLabelText('RegionSinuses').click());

const currentProtocol = () => useDescriptionSheetStore.getState().protocol;

describe('ClassicConstructorPanel', () => {
  it('opens on the body region picker', () => {
    const { getByText, queryByText } = renderPanel();

    expect(getByText('SelectBodyRegion')).toBeTruthy();
    expect(queryByText('BackToRegions')).toBeNull();
  });

  it('hands off to the selected region constructor', () => {
    const { getByLabelText, getByText } = renderPanel();

    pickLungs(getByLabelText);

    expect(getByText('BackToRegions')).toBeTruthy();
  });

  it('shows no side buttons for a midline region', () => {
    const { getByLabelText, queryByText } = renderPanel();

    pickLungs(getByLabelText);

    expect(queryByText('SelectSide')).toBeNull();
  });

  it('opens a paired region on the side picked on the silhouette', () => {
    const { getByLabelText, getByText } = renderPanel();

    pickKnee(getByLabelText, 'SideLeft');

    expect(getByText('RegionKnee — L')).toBeTruthy();
  });

  it('marks the picked side active and puts the opposite side next to it', () => {
    const { getByLabelText, getByText } = renderPanel();

    pickKnee(getByLabelText, 'SideLeft');

    const left = sideButton(getByLabelText, 'SideLeft');
    const right = sideButton(getByLabelText, 'SideRight');

    expect(left.getAttribute('aria-pressed')).toBe('true');
    expect(right.getAttribute('aria-pressed')).toBe('false');

    // Radiograph placement: the left side of the body sits on the right of the
    // screen, so the picked side must not be forced into the first slot.
    expect(getByText('SelectSide')).toBeTruthy();
    expect(left.compareDocumentPosition(right) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('reads both sides when both buttons are on', () => {
    const { getByLabelText, getByText } = renderPanel();

    pickKnee(getByLabelText, 'SideRight');
    act(() => sideButton(getByLabelText, 'SideLeft').click());

    expect(getByText('RegionKnee — R, L')).toBeTruthy();
    expect(sideButton(getByLabelText, 'SideRight').getAttribute('aria-pressed')).toBe('true');
    expect(sideButton(getByLabelText, 'SideLeft').getAttribute('aria-pressed')).toBe('true');
  });

  it('keeps at least one side active', () => {
    const { getByLabelText, getByText } = renderPanel();

    pickKnee(getByLabelText, 'SideRight');
    act(() => sideButton(getByLabelText, 'SideRight').click());

    expect(getByText('RegionKnee — R')).toBeTruthy();
    expect(sideButton(getByLabelText, 'SideRight').getAttribute('aria-pressed')).toBe('true');
  });

  it('does not reorder the side buttons when the second side is turned on', () => {
    const { getByLabelText } = renderPanel();

    pickKnee(getByLabelText, 'SideLeft');
    const before = getByLabelText('SideLeft').compareDocumentPosition(getByLabelText('SideRight'));

    act(() => sideButton(getByLabelText, 'SideRight').click());

    const after = getByLabelText('SideLeft').compareDocumentPosition(getByLabelText('SideRight'));
    expect(after).toBe(before);
  });

  it('starts the next paired region from its own picked side', () => {
    const { getByLabelText, getByText } = renderPanel();

    pickKnee(getByLabelText, 'SideLeft');
    act(() => getByText('BackToRegions').click());
    act(() => getByLabelText('RegionShoulder — SideRight').click());

    expect(getByText('RegionShoulder — R')).toBeTruthy();
    expect(sideButton(getByLabelText, 'SideLeft').getAttribute('aria-pressed')).toBe('false');
  });

  it('returns to the picker when the next patient is selected', () => {
    const { getByLabelText, getByText, queryByText, hangingProtocolService } = renderPanel();

    pickLungs(getByLabelText);
    expect(getByText('BackToRegions')).toBeTruthy();

    hangingProtocolService.broadcast(PATIENT_B);

    expect(getByText('SelectBodyRegion')).toBeTruthy();
    expect(queryByText('BackToRegions')).toBeNull();
  });

  it('starts over when returning to a patient read earlier', () => {
    const { getByLabelText, getByText, hangingProtocolService } = renderPanel();

    pickLungs(getByLabelText);
    hangingProtocolService.broadcast(PATIENT_B);
    hangingProtocolService.broadcast(PATIENT_A);

    // Coming back is a new reading session, not a resume of the previous one.
    expect(getByText('SelectBodyRegion')).toBeTruthy();
  });

  it('keeps the constructor open when another study of the same patient is opened', () => {
    const { getByLabelText, getByText, hangingProtocolService } = renderPanel();

    pickLungs(getByLabelText);

    hangingProtocolService.broadcast(PATIENT_A_PRIOR);

    expect(getByText('BackToRegions')).toBeTruthy();
  });

  it('keeps the constructor open across a stage change', () => {
    const { getByLabelText, getByText, hangingProtocolService } = renderPanel();

    pickLungs(getByLabelText);

    // Stage and layout changes reuse PROTOCOL_CHANGED without naming a study.
    hangingProtocolService.broadcast(undefined);

    expect(getByText('BackToRegions')).toBeTruthy();
  });

  it('opens the paranasal sinuses constructor from the head zone', () => {
    const { getByLabelText, getByText, queryByText } = renderPanel();

    pickSinuses(getByLabelText);

    expect(getByText('RegionSinuses')).toBeTruthy();
    // The region is midline: the only side buttons on screen are the maxillary
    // ones inside the constructor, so the panel must not add its own selector.
    expect(queryByText('SelectSide')).toBeNull();
  });

  it('starts the sinuses report on the normal wording', () => {
    const { getByLabelText } = renderPanel();

    pickSinuses(getByLabelText);

    expect(currentProtocol()).toEqual({
      region: 'Ro придаточных пазух носа:',
      paragraphs: [
        'На Ro-грамме ППН костной патологии не выявлено. Лобные и верхнечелюстные пазухи воздушные. Носовая перегородка не искривлена.',
      ],
      conclusion: 'ЗАКЛЮЧЕНИЕ:  Патологии не выявлено.',
    });
  });

  it('reads a maxillary sinus side with the darkening pattern picked for it', () => {
    const { getByLabelText, getByText } = renderPanel();

    pickSinuses(getByLabelText);
    act(() => sideButton(getByLabelText, 'SideLeft').click());
    act(() => getByText('SinusesDarkeningSubtotal').click());

    expect(currentProtocol().paragraphs[0]).toContain(
      'В левой верхнечелюстной пазухе определяется понижение прозрачности в виде субтотального затемнения'
    );
    expect(currentProtocol().conclusion).toBe(
      'ЗАКЛЮЧЕНИЕ:  Рентген признаки левостороннего синусита.'
    );
  });

  it('offers the horizontal fluid level and words it as an exudate', () => {
    const { getByLabelText, getByText } = renderPanel();

    pickSinuses(getByLabelText);
    act(() => sideButton(getByLabelText, 'SideRight').click());
    act(() => getByText('SinusesDarkeningHorizontal').click());

    expect(currentProtocol().paragraphs[0]).toContain(
      'В правой верхнечелюстной пазухе определяется понижение прозрачности в виде горизонтального уровня жидкости'
    );
    expect(currentProtocol().conclusion).toBe(
      'ЗАКЛЮЧЕНИЕ:  Рентген-картина экссудативного синусита справа.'
    );
  });

  it('words the frontal sinuses and the septum without asking for a side', () => {
    const { getByLabelText, queryByText } = renderPanel();

    pickSinuses(getByLabelText);
    // The pattern buttons only make sense for the maxillary sinuses, so they
    // stay hidden until a side is marked.
    expect(queryByText('SinusesDarkeningType')).toBeNull();

    act(() => getByLabelText('SinusesFrontalDarkening').click());
    act(() => getByLabelText('SinusesSeptumDeviated').click());

    expect(currentProtocol().paragraphs[0]).toContain('В лобных пазухах определяется затемнение');
    expect(currentProtocol().paragraphs[0]).toContain('Носовая перегородка искривлена');
    expect(currentProtocol().conclusion).toBe(
      'ЗАКЛЮЧЕНИЕ:  Рентген признаки фронтита. Искривление носовой перегородки.'
    );
  });

  it('returns the sinuses report to normal from the preset button', () => {
    const { getByLabelText, getByText } = renderPanel();

    pickSinuses(getByLabelText);
    act(() => sideButton(getByLabelText, 'SideRight').click());
    act(() => getByLabelText('SinusesFrontalDarkening').click());

    act(() => getByText('PresetNormal').click());

    expect(currentProtocol().conclusion).toBe('ЗАКЛЮЧЕНИЕ:  Патологии не выявлено.');
    expect(sideButton(getByLabelText, 'SideRight').getAttribute('aria-pressed')).toBe('false');
    expect(getByLabelText('SinusesFrontalDarkening').getAttribute('aria-checked')).toBe('false');
  });

  it('keeps the region picked before the first patient is known', () => {
    const { getByLabelText, getByText, hangingProtocolService } = renderPanel(
      createHangingProtocolService(undefined)
    );

    pickLungs(getByLabelText);

    // The first study to arrive belongs to the patient being read, so adopting
    // it must not look like a patient switch.
    hangingProtocolService.broadcast(PATIENT_A);

    expect(getByText('BackToRegions')).toBeTruthy();
  });
});
