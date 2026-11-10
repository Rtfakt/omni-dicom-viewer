import { formatHotkeyKeys, hotkeysForButton } from './toolbarHotkeys';

const setToolActiveToolbar = {
  commandName: 'setToolActiveToolbar',
  commandOptions: { toolGroupIds: ['default', 'mpr'] },
};

describe('formatHotkeyKeys', () => {
  it('formats modifier combos and single keys', () => {
    expect(formatHotkeyKeys(['ctrl+o'])).toBe('Ctrl+O');
    expect(formatHotkeyKeys(['ctrl+shift+['])).toBe('Ctrl+Shift+[');
    expect(formatHotkeyKeys(['ctrl++'])).toBe('Ctrl++');
    expect(formatHotkeyKeys(['f3'])).toBe('F3');
    expect(formatHotkeyKeys(['space'])).toBe('Space');
    expect(formatHotkeyKeys(['del'])).toBe('Del');
    expect(formatHotkeyKeys('z')).toBe('Z');
  });

  it('joins bare parts the same way HotkeysManager binds them', () => {
    expect(formatHotkeyKeys(['shift', 'e'])).toBe('Shift+E');
  });
});

describe('hotkeysForButton', () => {
  const definitions = {
    zoom: {
      commandName: 'setToolActive',
      commandOptions: { toolName: 'Zoom' },
      keys: ['z'],
    },
    windowLevel: {
      commandName: 'setToolActive',
      commandOptions: { toolName: 'WindowLevel' },
      keys: ['w'],
    },
    pencil: {
      commandName: 'setToolActive',
      commandOptions: { toolName: 'PlanarFreehandROI' },
      keys: ['p'],
    },
    polygon: {
      commandName: 'setToolActive',
      commandOptions: { toolName: 'PlanarFreehandROI' },
      keys: ['g'],
    },
    cine: {
      commandName: 'toggleCine',
      keys: ['space'],
    },
    volume: {
      commandName: 'setHangingProtocol',
      commandOptions: { protocolId: 'only3D' },
      keys: ['f3'],
    },
    otherProtocol: {
      commandName: 'setHangingProtocol',
      commandOptions: { protocolId: 'mpr' },
      keys: ['f4'],
    },
    axial: {
      commandName: 'setMprOrientation',
      commandOptions: { orientation: 'axial' },
      keys: ['ctrl+alt+3'],
    },
    openFiles: {
      commandName: 'openLocalDicomFiles',
      keys: ['ctrl+o'],
    },
  };

  it('reads the tool hotkey from setToolActive, not a hardcoded key', () => {
    expect(
      hotkeysForButton(definitions, { id: 'Zoom', commands: setToolActiveToolbar })
    ).toBe('Z');
    expect(
      hotkeysForButton(definitions, { id: 'WindowLevel', commands: setToolActiveToolbar })
    ).toBe('W');
  });

  it('follows a changed binding', () => {
    const rebound = {
      ...definitions,
      zoom: { ...definitions.zoom, keys: ['q'] },
    };
    expect(hotkeysForButton(rebound, { id: 'Zoom', commands: setToolActiveToolbar })).toBe('Q');
  });

  it('lists every binding that launches the same tool', () => {
    expect(
      hotkeysForButton(definitions, { id: 'PlanarFreehandROI', commands: setToolActiveToolbar })
    ).toBe('P, G');
  });

  it('matches option-less commands and refuses a different protocol', () => {
    expect(hotkeysForButton(definitions, { id: 'Cine', commands: 'toggleCine' })).toBe('Space');
    expect(
      hotkeysForButton(definitions, {
        id: 'Volume3D',
        commands: {
          commandName: 'setHangingProtocol',
          commandOptions: { protocolId: 'only3D' },
        },
      })
    ).toBe('F3');
    expect(
      hotkeysForButton(definitions, {
        id: 'MPR',
        commands: {
          commandName: 'setHangingProtocol',
          commandOptions: { protocolId: 'mpr' },
        },
      })
    ).toBe('F4');
    expect(
      hotkeysForButton(definitions, {
        id: 'MPRAxial',
        commands: {
          commandName: 'setMprOrientation',
          commandOptions: { orientation: 'axial' },
        },
      })
    ).toBe('Ctrl+Alt+3');
  });

  it('does not invent a hotkey for a command that has none', () => {
    expect(hotkeysForButton(definitions, { id: 'Reset', commands: 'resetViewport' })).toBe('');
    expect(hotkeysForButton(definitions, { id: 'Layout', commands: undefined })).toBe('');
  });

  it('formats a string key saved from the preferences dialog', () => {
    expect(
      hotkeysForButton(
        { open: { commandName: 'openLocalDicomFiles', keys: 'ctrl+shift+o' } },
        { id: 'OpenLocalFiles', commands: 'openLocalDicomFiles' }
      )
    ).toBe('Ctrl+Shift+O');
  });
});
