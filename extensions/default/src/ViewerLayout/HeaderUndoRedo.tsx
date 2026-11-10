import React from 'react';
import { useTranslation } from 'react-i18next';
import { Button, Icons, Tooltip, TooltipContent, TooltipTrigger } from '@ohif/ui-next';
import { hotkeysForButton, useHotkeyDefinitionsVersion, useSystem } from '@ohif/core';

/**
 * Undo/redo buttons, shipped as one of the `ohif.headerRightSide` items. Like
 * every item in that list it takes no props and gets what it needs from
 * `useSystem()`, so a site can reorder or drop it without touching the header.
 */
function HeaderUndoRedo() {
  const { commandsManager, hotkeysManager } = useSystem();
  const hotkeyVersion = useHotkeyDefinitionsVersion();
  const { t } = useTranslation('UserPreferencesModal');
  const definitions = hotkeyVersion >= 0 ? hotkeysManager?.hotkeyDefinitions : undefined;

  const undoHotkey = hotkeysForButton(definitions, { id: 'undo', commands: 'undo' });
  const redoHotkey = hotkeysForButton(definitions, { id: 'redo', commands: 'redo' });

  return (
    <div className="text-primary flex cursor-pointer items-center">
      <CommandIconButton
        label={t('Undo')}
        hotkey={undoHotkey}
        data-cy="undo-btn"
        onClick={() => commandsManager.run('undo')}
      >
        <Icons.Undo className="" />
      </CommandIconButton>
      <CommandIconButton
        label={t('Redo')}
        hotkey={redoHotkey}
        data-cy="redo-btn"
        onClick={() => commandsManager.run('redo')}
      >
        <Icons.Redo className="" />
      </CommandIconButton>
    </div>
  );
}

function CommandIconButton({
  label,
  hotkey,
  children,
  onClick,
  'data-cy': dataCy,
}: {
  label: string;
  hotkey?: string;
  children: React.ReactNode;
  onClick: () => void;
  'data-cy': string;
}) {
  const accessibleName = hotkey ? `${label} (${hotkey})` : label;

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span>
          <Button
            variant="ghost"
            className="hover:bg-muted"
            data-cy={dataCy}
            aria-label={accessibleName}
            onClick={onClick}
          >
            {children}
          </Button>
        </span>
      </TooltipTrigger>
      <TooltipContent side="bottom">
        <div className="space-y-1">
          <div className="text-sm">{label}</div>
          {hotkey ? <div className="text-muted-foreground text-xs">{hotkey}</div> : null}
        </div>
      </TooltipContent>
    </Tooltip>
  );
}

export default HeaderUndoRedo;
