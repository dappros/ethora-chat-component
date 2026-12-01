import React, { FC } from 'react';
import styled from 'styled-components';
import { IConfig } from '../../types/types';
import { useT } from '../../i18n/useT';

export const showsMachineTranslationNotice = (config?: IConfig): boolean =>
  config?.translates?.showMachineTranslationNotice !== false;

const Notice = styled.div`
  margin-top: 4px;
  font-size: var(--ethora-font-size-xs, 12px);
  line-height: 1.35;
  font-style: italic;
  color: currentColor;
  opacity: 0.6;
`;

export const MachineTranslationNotice: FC = () => {
  const t = useT();
  return (
    <Notice className="message-machine-translation-notice" data-testid="machine-translation-notice">
      {t('translation.machineNotice')}
    </Notice>
  );
};

export default MachineTranslationNotice;
