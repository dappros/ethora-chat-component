import React, { FC } from 'react';
import { EditIcon } from '../../assets/icons';
import { styled } from 'styled-components';
import { useT } from '../../i18n/useT';

export const EditContainer = styled.div`
  background-color: #0052CD0D;
  padding: 12px 24px;
  display: flex;
  align-items: center;
  justify-content: space-between;
`;

export const EditInfoBox = styled.div`
  display: flex;
  align-items: center;
`;

export const EditTitle = styled.div`
  margin: 0px;
  color: rgb(140, 140, 140);
  [data-ethora-color-scheme='dark'] & {
    color: var(--ethora-color-text-muted);
  }
  text-align: start;
  font-size: 12px;
  padding-bottom: 4px;
`;

const EditCloseButton = styled.button`
  font-size: 24px;
  background: none;
  border: none;
  cursor: pointer;
  color: #888;
  border-radius: 8px;
  [data-ethora-color-scheme='dark'] & {
    color: var(--ethora-color-text-muted);
  }
`;

export const EditText = styled.div`
  margin: 0px;
  font-size: 16px;
  text-align: start;
`;

interface EditWrapperProps {
  text: string;
  onClose: () => void;
}

export const EditWrapper: FC<EditWrapperProps> = ({ text, onClose }) => {
  const t = useT();
  return (
    <EditContainer>
      <EditInfoBox>
        <div style={{
          paddingBlock: 9,
          paddingInlineEnd: 20,
          borderInlineEnd: '1px solid #0052CD'
        }}>
          <EditIcon color='#0052CD'/>
        </div>
        <div style={{ paddingInlineStart: 20 }}>
          <EditTitle>{t('message.editTitle')}</EditTitle>
          <EditText>{text}</EditText>
        </div>
      </EditInfoBox>
      <EditCloseButton onClick={onClose} aria-label={t('action.cancel')}>
          &times;
      </EditCloseButton>
    </EditContainer>
  );
};
