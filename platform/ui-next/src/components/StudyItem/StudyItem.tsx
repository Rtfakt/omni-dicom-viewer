import React from 'react';
import PropTypes from 'prop-types';
import { ThumbnailList } from '../ThumbnailList';

import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '../Accordion';
import { Tooltip, TooltipContent, TooltipTrigger } from '../Tooltip';

const StudyItem = ({
  date,
  description,
  patientName,
  patientBirthDate,
  numInstances,
  modalities,
  onClick,
  onExpandedChange,
  isExpanded,
  displaySets,
  activeDisplaySetInstanceUIDs,
  onClickThumbnail,
  onDoubleClickThumbnail,
  onClickUntrack,
  viewPreset = 'thumbnails',
  ThumbnailMenuItems,
  StudyMenuItems,
  StudyInstanceUID,
}: withAppTypes) => {
  const patientSummary = [patientName, patientBirthDate].filter(Boolean).join(', ');

  return (
    <Accordion
      type="single"
      collapsible
      value={isExpanded ? 'study-item' : ''}
      onValueChange={value => onExpandedChange?.(value === 'study-item')}
    >
      <AccordionItem value="study-item">
        <div className="hover:bg-accent bg-popover flex h-[40px] w-full items-center overflow-hidden rounded">
          <button
            type="button"
            className="flex h-full min-w-0 flex-1 flex-row items-center justify-between px-2 text-left"
            onClick={onClick}
          >
            <div className="flex min-w-0 flex-col items-start text-[13px]">
              {patientSummary && (
                <Tooltip>
                  <TooltipContent>{patientSummary}</TooltipContent>
                  <TooltipTrigger
                    className="w-full"
                    asChild
                  >
                    <div className="text-foreground h-[18px] w-full overflow-hidden truncate whitespace-nowrap text-left">
                      {patientSummary}
                    </div>
                  </TooltipTrigger>
                </Tooltip>
              )}
              <Tooltip>
                <TooltipContent>{description || date}</TooltipContent>
                <TooltipTrigger
                  className="w-full"
                  asChild
                >
                  <div className="text-muted-foreground h-[18px] w-full overflow-hidden truncate whitespace-nowrap text-left text-[11px]">
                    {date}
                  </div>
                </TooltipTrigger>
              </Tooltip>
            </div>
            <div className="text-muted-foreground flex flex-col items-end pl-[10px] text-[12px]">
              <div className="max-w-[150px] overflow-hidden text-ellipsis">{modalities}</div>
              <div>{numInstances}</div>
            </div>
          </button>
          {StudyMenuItems && (
            <div className="ml-2 flex items-center">
              <StudyMenuItems StudyInstanceUID={StudyInstanceUID} />
            </div>
          )}
          <AccordionTrigger
            className="h-10 w-8 flex-none shrink-0 justify-center px-1 py-0"
            aria-label="Toggle study"
          />
        </div>
        <AccordionContent
          onClick={event => {
            event.stopPropagation();
          }}
        >
          {isExpanded && displaySets && (
            <ThumbnailList
              thumbnails={displaySets}
              activeDisplaySetInstanceUIDs={activeDisplaySetInstanceUIDs}
              onThumbnailClick={onClickThumbnail}
              onThumbnailDoubleClick={onDoubleClickThumbnail}
              onClickUntrack={onClickUntrack}
              viewPreset={viewPreset}
              ThumbnailMenuItems={ThumbnailMenuItems}
            />
          )}
        </AccordionContent>
      </AccordionItem>
    </Accordion>
  );
};

StudyItem.propTypes = {
  date: PropTypes.string.isRequired,
  description: PropTypes.string,
  patientName: PropTypes.string,
  patientBirthDate: PropTypes.string,
  modalities: PropTypes.string.isRequired,
  numInstances: PropTypes.number.isRequired,
  isActive: PropTypes.bool,
  onClick: PropTypes.func.isRequired,
  onExpandedChange: PropTypes.func,
  isExpanded: PropTypes.bool,
  displaySets: PropTypes.array,
  activeDisplaySetInstanceUIDs: PropTypes.array,
  onClickThumbnail: PropTypes.func,
  onDoubleClickThumbnail: PropTypes.func,
  onClickUntrack: PropTypes.func,
  viewPreset: PropTypes.string,
  StudyMenuItems: PropTypes.func,
  StudyInstanceUID: PropTypes.string,
};

export { StudyItem };
