import React from 'react';
import { useTranslation } from 'react-i18next';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Icons,
} from '@ohif/ui-next';
import type { SidePanelHeaderProps } from '@ohif/ui-next';

/**
 * Panel names this header treats as the AI workspace, in the order it lists
 * them. They are matched by name because that is all `PanelService` keeps from
 * a panel module entry, and the order here is the order of the buttons: the
 * chat first, the report constructor next to it.
 */
const AI_TABS = ['aiChat', 'aiConstructor'];

/**
 * Tab name → label key. The segmentation and measurement panels ship English
 * labels, so they are named here instead of read from the entry: the menu is
 * the one place a reader looks for them by name.
 */
const OTHER_TAB_LABEL_KEYS: Record<string, { namespace: string; key: string }> = {
  panelSegmentation: { namespace: 'SidePanel', key: 'Segmentation' },
  panelSegmentationWithToolsLabelMap: { namespace: 'SidePanel', key: 'Segmentation' },
  panelSegmentationWithToolsContour: { namespace: 'SidePanel', key: 'Segmentation' },
  panelMeasurement: { namespace: 'SidePanel', key: 'Measurements' },
  trackedMeasurements: { namespace: 'SidePanel', key: 'Measurements' },
};

/**
 * Header for the right side panel.
 *
 * The panel holds two kinds of tab: the AI workspace (chat and report
 * constructor, which the reader switches between constantly) and the
 * segmentation / measurement / model-export tabs, which are opened
 * occasionally. So the AI tabs get their names, and everything else folds into
 * one menu — the icons alone gave no way to tell the segmentation tab from the
 * measurement tab without hovering.
 *
 * The collapse control is not drawn here: `SidePanel` renders it on the left
 * edge for every header, so the panel closes the same way as before.
 */
export default function AiRightPanelHeader({
  tabs,
  activeTabIndex,
  onSelectTab,
}: SidePanelHeaderProps) {
  const { t } = useTranslation('AI');
  const { t: tSidePanel } = useTranslation('SidePanel');

  // Sorted by AI_TABS so the pair reads in a fixed order even if a mode lists
  // the panels the other way round.
  const aiTabs = AI_TABS.map(name => ({
    tab: tabs.find(tab => tab.name === name),
    index: tabs.findIndex(tab => tab.name === name),
  })).filter(({ tab, index }) => Boolean(tab) && index >= 0);

  const otherTabs = tabs
    .map((tab, index) => ({ tab, index }))
    .filter(({ tab }) => !AI_TABS.includes(tab.name));

  const activeTab = tabs[activeTabIndex];
  const activeIsOther = Boolean(activeTab) && !AI_TABS.includes(activeTab.name);

  // When one of the menu's tabs is open, the menu button says which: the icons
  // inside are not visible while the menu is closed, and a bare "…" would leave
  // the reader without the name of the panel they are looking at.
  const activeOtherLabel =
    activeIsOther && activeTab
      ? OTHER_TAB_LABEL_KEYS[activeTab.name]
        ? tSidePanel(OTHER_TAB_LABEL_KEYS[activeTab.name].key)
        : (activeTab.label ?? activeTab.name)
      : null;

  return (
    <>
      <div className="flex min-w-0 flex-1 items-center gap-1">
        {aiTabs.map(({ tab, index }) => {
          const isActive = index === activeTabIndex;

          return (
            <button
              key={tab.name}
              type="button"
              data-cy={`${tab.name}-btn`}
              aria-pressed={isActive}
              onClick={() => onSelectTab(index)}
              className={`h-full min-w-0 flex-1 rounded px-1 text-[11px] leading-[1.25] transition-colors ${
                isActive
                  ? 'bg-primary/20 text-primary font-medium'
                  : 'text-foreground hover:bg-primary/10'
              }`}
            >
              {tab.label}
            </button>
          );
        })}

        {otherTabs.length > 0 ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                data-cy="side-panel-more-btn"
                aria-label={activeOtherLabel ?? t('MorePanelTabs')}
                title={activeOtherLabel ?? t('MorePanelTabs')}
                className={`flex h-full w-8 shrink-0 items-center justify-center gap-0 rounded ${
                  activeIsOther
                    ? 'bg-primary/20 text-primary font-medium'
                    : 'text-primary hover:bg-primary/10'
                }`}
              >
                {activeIsOther ? <Icons.More className="h-4 w-4" /> : null}
                <Icons.ChevronDown className="h-3 w-3" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {otherTabs.map(({ tab, index }) => {
                const label = OTHER_TAB_LABEL_KEYS[tab.name]
                  ? tSidePanel(OTHER_TAB_LABEL_KEYS[tab.name].key)
                  : (tab.label ?? tab.name);

                return (
                  <DropdownMenuItem
                    key={tab.name}
                    data-cy={`${tab.name}-menu-item`}
                    onSelect={() => onSelectTab(index)}
                  >
                    <span className="flex w-full items-center gap-2">
                      {React.createElement(Icons[tab.iconName] || Icons.MissingIcon, {
                        className: 'text-primary h-4 w-4',
                      })}
                      <span>{label}</span>
                      {index === activeTabIndex ? (
                        <Icons.Checked className="text-primary ml-auto h-3.5 w-3.5" />
                      ) : null}
                    </span>
                  </DropdownMenuItem>
                );
              })}
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null}
      </div>
    </>
  );
}
