type CommandRef = {
  commandName: string;
  commandOptions: Record<string, unknown>;
};

export type HotkeyDefinitionLike = {
  commandName?: string;
  commandOptions?: Record<string, unknown>;
  keys?: string | string[];
};

export type ToolbarButtonLike = {
  id?: string;
  commands?: unknown;
};

const MODIFIERS = ['ctrl', 'control', 'shift', 'alt', 'option', 'meta', 'cmd', 'command'];

const KEY_LABELS: Record<string, string> = {
  ctrl: 'Ctrl',
  control: 'Ctrl',
  shift: 'Shift',
  alt: 'Alt',
  option: 'Alt',
  meta: 'Meta',
  cmd: 'Cmd',
  command: 'Cmd',
  space: 'Space',
  esc: 'Esc',
  escape: 'Esc',
  del: 'Del',
  delete: 'Del',
  backspace: 'Backspace',
  up: '↑',
  down: '↓',
  left: '←',
  right: '→',
  pageup: 'Page Up',
  pagedown: 'Page Down',
  home: 'Home',
  end: 'End',
  enter: 'Enter',
  return: 'Enter',
  tab: 'Tab',
  plus: '+',
  minus: '-',
};

function formatKey(key: string): string {
  if (KEY_LABELS[key]) {
    return KEY_LABELS[key];
  }
  if (/^f\d{1,2}$/.test(key)) {
    return key.toUpperCase();
  }
  if (key.length === 1) {
    return key.toUpperCase();
  }
  return key;
}

/**
 * Formats one Mousetrap combo (`ctrl+shift+o`, `f3`, `space`) for display.
 * A trailing `+` is kept, so `ctrl++` stays `Ctrl++`.
 */
export function formatHotkeyCombo(combo: string): string {
  let rest = combo.trim().toLowerCase();
  if (!rest) {
    return '';
  }

  const modifiers: string[] = [];
  let changed = true;
  while (changed && rest) {
    changed = false;
    for (const modifier of MODIFIERS) {
      if (rest === modifier) {
        modifiers.push(KEY_LABELS[modifier]);
        rest = '';
        break;
      }
      if (rest.startsWith(`${modifier}+`)) {
        modifiers.push(KEY_LABELS[modifier]);
        rest = rest.slice(modifier.length + 1);
        changed = true;
        break;
      }
    }
  }

  if (!rest) {
    return modifiers.join('+');
  }

  return [...modifiers, formatKey(rest)].join('+');
}

/**
 * Formats the `keys` field stored by HotkeysManager.
 * An array of bare parts (`['ctrl', 'o']`) is one combo, matching
 * `HotkeysManager._bindHotkeys`, which joins that array with `+`.
 * An array of full combos (`['g']` is not this case; `['ctrl+o']` is one combo)
 * is formatted entry by entry.
 */
export function formatHotkeyKeys(keys: string | string[] | undefined): string {
  if (keys == null || keys === '') {
    return '';
  }

  const list = (Array.isArray(keys) ? keys : [keys]).map(part => String(part)).filter(Boolean);
  if (!list.length) {
    return '';
  }

  if (list.length > 1 && list.every(part => !part.includes('+'))) {
    return formatHotkeyCombo(list.join('+'));
  }

  return list
    .map(part => formatHotkeyCombo(part))
    .filter(Boolean)
    .join(', ');
}

function asCommandList(commands: unknown): CommandRef[] {
  const list = Array.isArray(commands) ? commands : commands != null ? [commands] : [];
  const refs: CommandRef[] = [];

  list.forEach(item => {
    if (typeof item === 'string') {
      refs.push({ commandName: item, commandOptions: {} });
      return;
    }
    if (item && typeof item === 'object' && typeof (item as CommandRef).commandName === 'string') {
      const command = item as { commandName: string; commandOptions?: Record<string, unknown> };
      refs.push({
        commandName: command.commandName,
        commandOptions: command.commandOptions ?? {},
      });
    }
  });

  return refs;
}

function valuesEqual(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) {
    return true;
  }
  if (typeof left !== 'object' || typeof right !== 'object' || left == null || right == null) {
    return false;
  }
  try {
    return JSON.stringify(left) === JSON.stringify(right);
  } catch {
    return false;
  }
}

/**
 * A hotkey matches when its command name matches and every option it declares
 * is present on the button command. A hotkey with no options matches only a
 * button command that also has no options, so a generic binding cannot attach
 * to a more specific one.
 */
function optionsMatch(
  hotkeyOptions: Record<string, unknown> | undefined,
  buttonOptions: Record<string, unknown> | undefined
): boolean {
  const required = hotkeyOptions ?? {};
  const actual = buttonOptions ?? {};
  const requiredKeys = Object.keys(required);

  if (!requiredKeys.length) {
    return Object.keys(actual).length === 0;
  }

  return requiredKeys.every(key => valuesEqual(required[key], actual[key]));
}

function toolNameForButton(button: ToolbarButtonLike, commands: CommandRef[]): string | undefined {
  for (const command of commands) {
    const toolName = command.commandOptions.toolName;
    if (typeof toolName === 'string' && toolName) {
      return toolName;
    }
  }

  const activatesTool = commands.some(
    command => command.commandName === 'setToolActiveToolbar' || command.commandName === 'setToolActive'
  );

  return activatesTool ? button.id : undefined;
}

/**
 * Hotkey label for a toolbar button, taken from the bindings currently
 * registered on HotkeysManager (including keys the user saved in preferences).
 * Returns an empty string when nothing is bound to that command.
 */
export function hotkeysForButton(
  definitions: Record<string, HotkeyDefinitionLike> | HotkeyDefinitionLike[] | undefined,
  button: ToolbarButtonLike
): string {
  if (!definitions || !button) {
    return '';
  }

  const defs = Array.isArray(definitions) ? definitions : Object.values(definitions);
  const commands = asCommandList(button.commands);
  const targets = [...commands];
  const toolName = toolNameForButton(button, commands);

  if (toolName) {
    targets.push({ commandName: 'setToolActive', commandOptions: { toolName } });
  }

  const labels: string[] = [];
  const seen = new Set<string>();

  defs.forEach(definition => {
    if (!definition?.commandName) {
      return;
    }
    const label = formatHotkeyKeys(definition.keys);
    if (!label || seen.has(label)) {
      return;
    }
    const matches = targets.some(
      target =>
        target.commandName === definition.commandName &&
        optionsMatch(definition.commandOptions, target.commandOptions)
    );
    if (!matches) {
      return;
    }
    seen.add(label);
    labels.push(label);
  });

  return labels.join(', ');
}

type ToolbarButtonWithProps = {
  id?: string;
  componentProps?: {
    id?: string;
    commands?: unknown;
    hotkey?: string;
    [key: string]: unknown;
  };
};

/** Copies `hotkey` onto toolbar button props from the live hotkey definitions. */
export function applyToolbarHotkey<T extends ToolbarButtonWithProps>(
  button: T,
  definitions: Record<string, HotkeyDefinitionLike> | HotkeyDefinitionLike[] | undefined
): T {
  if (!button?.componentProps) {
    return button;
  }

  const hotkey = hotkeysForButton(definitions, {
    id: button.componentProps.id ?? button.id,
    commands: button.componentProps.commands,
  });

  if ((button.componentProps.hotkey || '') === hotkey) {
    return button;
  }

  if (!hotkey) {
    const { hotkey: _omit, ...componentProps } = button.componentProps;
    return { ...button, componentProps };
  }

  return {
    ...button,
    componentProps: {
      ...button.componentProps,
      hotkey,
    },
  };
}
