import React from 'react';
import { useTranslation } from 'react-i18next';
import { FooterAction } from '@ohif/ui-next';

export function UntrackSeriesModal({ hide, onConfirm, message }) {
  const { t } = useTranslation('MeasurementTable');
  return (
    <div className="text-foreground text-[13px]">
      <div>
        <p>{message}</p>
        <p className="mt-2">
          {t('This action cannot be undone and will delete all your existing measurements.')}
        </p>
      </div>
      <FooterAction className="mt-4">
        <FooterAction.Right>
          <FooterAction.Secondary
            dataCY="untracked-series-modal-cancel-button"
            onClick={hide}
          >
            {t('Cancel')}
          </FooterAction.Secondary>
          <FooterAction.Primary
            dataCY="untracked-series-modal-confirm-button"
            onClick={() => {
              onConfirm();
              hide();
            }}
          >
            {t('Untrack')}
          </FooterAction.Primary>
        </FooterAction.Right>
      </FooterAction>
    </div>
  );
}
