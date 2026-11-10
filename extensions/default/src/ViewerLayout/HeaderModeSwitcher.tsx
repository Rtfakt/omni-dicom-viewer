import React, { useMemo } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
  Icons,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@ohif/ui-next';
import { useAppConfig } from '@state';

import {
  SWITCHABLE_MODE_ROUTES,
  buildModeSwitchLocation,
  getCurrentModeRoute,
  getModeFallbackLabelKey,
} from './modeSwitchPath';

type LoadedMode = {
  routeName?: string;
  displayName?: string;
  hide?: boolean;
};

function HeaderModeSwitcher() {
  const { t } = useTranslation('Header');
  const { t: tModes } = useTranslation('Modes');
  const navigate = useNavigate();
  const location = useLocation();
  const [appConfig] = useAppConfig();

  const currentRoute = getCurrentModeRoute(location.pathname);
  const loadedModes = (appConfig?.loadedModes ?? []) as LoadedMode[];

  const modes = useMemo(() => {
    return SWITCHABLE_MODE_ROUTES.map(routeName => {
      const loaded = loadedModes.find(mode => mode.routeName === routeName && !mode.hide);
      return {
        routeName,
        displayName: loaded?.displayName || tModes(getModeFallbackLabelKey(routeName)),
      };
    });
  }, [loadedModes, tModes]);

  const currentLabel =
    modes.find(mode => mode.routeName === currentRoute)?.displayName ||
    tModes(getModeFallbackLabelKey(currentRoute));

  const handleSelect = (routeName: string) => {
    if (!routeName || routeName === currentRoute) {
      return;
    }

    const next = buildModeSwitchLocation(location.pathname, location.search, routeName);
    navigate(`${next.pathname}${next.search}`);
  };

  return (
    <DropdownMenu>
      <Tooltip>
        <TooltipTrigger asChild>
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              className="text-primary hover:bg-muted pointer-events-auto relative z-10 mr-2 h-auto gap-1 px-2 py-1 text-sm font-medium"
              data-cy="header-mode-switcher"
              aria-label={t('Select viewer mode')}
            >
              <span>{currentLabel}</span>
              <Icons.ChevronDown className="h-4 w-4" />
            </Button>
          </DropdownMenuTrigger>
        </TooltipTrigger>
        <TooltipContent side="bottom">
          <div className="text-sm">{t('Select viewer mode')}</div>
        </TooltipContent>
      </Tooltip>
      <DropdownMenuContent align="start">
        <DropdownMenuRadioGroup
          value={currentRoute}
          onValueChange={handleSelect}
        >
          {modes.map(mode => (
            <DropdownMenuRadioItem
              key={mode.routeName}
              value={mode.routeName}
            >
              {mode.displayName}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export default HeaderModeSwitcher;
