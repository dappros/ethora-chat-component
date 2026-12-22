import React, { useEffect, useState } from 'react';
import styled, { keyframes } from 'styled-components';
import { MOTION_EASE, reducedMotion } from '../../styles/motion';
import { useT } from '../../i18n/useT';

const slideDown = keyframes`
  from {
    opacity: 0;
    transform: translateY(-100%);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
`;

const BannerContainer = styled.div`
  background-color: var(--ethora-color-danger, #d92d20);
  color: var(--ethora-color-text-on-primary, #fff);
  padding: var(--ethora-space-2, 8px) var(--ethora-space-4, 16px);
  text-align: center;
  font-family: var(--ethora-font-family, 'Inter', sans-serif);
  font-size: var(--ethora-font-size-sm, 14px);
  font-weight: 500;
  width: 100%;
  box-sizing: border-box;
  z-index: 1000;
  position: absolute;
  top: 0;
  left: 0;
  border-radius: 0 0 var(--ethora-radius-md, 12px) var(--ethora-radius-md, 12px);
  box-shadow: var(--ethora-shadow-sm, 0 1px 4px rgba(16, 24, 40, 0.08));
  animation: ${slideDown} var(--ethora-motion-base, 220ms) ${MOTION_EASE} both;
  ${reducedMotion}
`;

interface ConnectionBannerProps {
  message?: string;
  /** Polled; when true the banner shows `givenUpMessage` and a Retry button. */
  isGivenUp?: () => boolean;
  givenUpMessage?: string;
  onRetry?: () => void;
}

const ConnectionBanner: React.FC<ConnectionBannerProps> = ({
  message,
  isGivenUp,
  givenUpMessage,
  onRetry,
}) => {
  const t = useT();
  const [gaveUp, setGaveUp] = useState(false);
  useEffect(() => {
    if (!isGivenUp) return;
    const id = setInterval(() => setGaveUp(isGivenUp()), 1000);
    return () => clearInterval(id);
  }, [isGivenUp]);
  if (!gaveUp) return <BannerContainer>{message ?? t('connection.retrying')}</BannerContainer>;
  return (
    <BannerContainer>
      {givenUpMessage ?? `${t('call.error.p2pConnectionLost')}.`}{' '}
      <button
        type="button"
        onClick={onRetry}
        style={{ font: 'inherit', cursor: 'pointer' }}
      >
        {t('message.retry')}
      </button>
    </BannerContainer>
  );
};

export default ConnectionBanner;
