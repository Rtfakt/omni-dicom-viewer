import React, { ReactNode } from 'react';
import classNames from 'classnames';
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  Icons,
  Button,
  ToolButton,
  Tooltip,
  TooltipTrigger,
  TooltipContent,
} from '../';
import { IconPresentationProvider } from '@ohif/ui-next';

import NavBar from '../NavBar';

// Todo: we should move this component to composition and remove props base

interface HeaderProps {
  children?: ReactNode;
  menuOptions: Array<{
    title: string;
    icon?: string;
    onClick: () => void;
  }>;
  isReturnEnabled?: boolean;
  onClickReturnButton?: () => void;
  isSticky?: boolean;
  WhiteLabeling?: {
    createLogoComponentFn?: (React: any, props: any) => ReactNode;
  };
  Secondary?: ReactNode;
  /**
   * Ordered slots filling the right of the menu bar, ahead of the settings
   * menu — patient info, undo/redo, whatever a site puts there. Each is
   * followed by a separator, and a slot whose content renders nothing takes
   * its separator with it.
   */
  RightSide?: ReactNode[];
  /**
   * Content immediately after the logo, outside the return-to-worklist click
   * target — used for the current viewer mode name and its menu.
   */
  LogoAdjacent?: ReactNode;
  /** Hover label for the logo/back control that leaves the viewer. */
  returnTooltip?: string;
  /** Hover label for the settings menu button. */
  menuButtonTooltip?: string;
}

function Header({
  children,
  menuOptions,
  isReturnEnabled = true,
  onClickReturnButton,
  isSticky = false,
  WhiteLabeling,
  RightSide = [],
  Secondary,
  LogoAdjacent,
  returnTooltip,
  menuButtonTooltip,
  ...props
}: HeaderProps): ReactNode {
  const onClickReturn = () => {
    if (isReturnEnabled && onClickReturnButton) {
      onClickReturnButton();
    }
  };

  return (
    <IconPresentationProvider
      size="large"
      IconContainer={ToolButton}
    >
      <NavBar
        isSticky={isSticky}
        {...props}
      >
        <div className="flex h-[48px] items-center">
          <div className="z-10 flex shrink-0 items-center">
            <Tooltip>
              <TooltipTrigger asChild>
                <div
                  className={classNames(
                    'mr-3 inline-flex items-center',
                    isReturnEnabled && 'cursor-pointer'
                  )}
                  onClick={onClickReturn}
                  data-cy="return-to-work-list"
                  aria-label={returnTooltip}
                  role={isReturnEnabled ? 'button' : undefined}
                >
                  {isReturnEnabled && <Icons.ArrowLeft className="text-primary ml-1 h-7 w-7" />}
                  <div className="ml-1">
                    {WhiteLabeling?.createLogoComponentFn?.(React, props) || <Icons.OmniLogo />}
                  </div>
                </div>
              </TooltipTrigger>
              {returnTooltip ? (
                <TooltipContent side="bottom">
                  <div className="text-sm">{returnTooltip}</div>
                </TooltipContent>
              ) : null}
            </Tooltip>
            {LogoAdjacent}
          </div>
          <div className="ohif-scrollbar min-w-0 flex-1 overflow-auto">
            <div
              className="flex items-center justify-center gap-1 px-1"
              style={{ width: 'max-content', minWidth: '100%' }}
            >
              {Secondary}
              {children}
            </div>
          </div>
          <div className="z-10 flex shrink-0 select-none items-center">
            {RightSide.map((item, index) => (
              // The separator is an `::after` so that `empty:hidden` can drop
              // the whole slot — separator included — when the item rendered
              // nothing (e.g. patient info with `showPatientInfo: 'disabled'`).
              <div
                key={index}
                className="after:border-muted flex items-center empty:hidden after:mx-1.5 after:h-[25px] after:border-r after:content-['']"
              >
                {item}
              </div>
            ))}
            <div className="flex-shrink-0">
              <DropdownMenu>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <DropdownMenuTrigger asChild>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="text-primary hover:bg-muted h-10 w-10"
                        aria-label={menuButtonTooltip}
                      >
                        <Icons.GearSettings />
                      </Button>
                    </DropdownMenuTrigger>
                  </TooltipTrigger>
                  {menuButtonTooltip ? (
                    <TooltipContent side="bottom">
                      <div className="text-sm">{menuButtonTooltip}</div>
                    </TooltipContent>
                  ) : null}
                </Tooltip>
                <DropdownMenuContent align="end">
                  {menuOptions.map((option, index) => {
                    const IconComponent = option.icon
                      ? Icons[option.icon as keyof typeof Icons]
                      : null;
                    return (
                      <DropdownMenuItem
                        key={index}
                        onSelect={option.onClick}
                        className="flex items-center gap-2 py-2"
                      >
                        {IconComponent && (
                          <span className="flex h-4 w-4 items-center justify-center">
                            <Icons.ByName name={option.icon} />
                          </span>
                        )}
                        <span className="flex-1">{option.title}</span>
                      </DropdownMenuItem>
                    );
                  })}
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </div>
        </div>
      </NavBar>
    </IconPresentationProvider>
  );
}

export default Header;
