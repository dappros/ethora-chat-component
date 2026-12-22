import React from 'react';
import styled from 'styled-components';

// Dark-scheme overrides for icons whose light colours are fixed literals
// with no matching token. Scoped to the chat root's
// `data-ethora-color-scheme` attribute so light mode keeps the literals.
const PdfIconSvg = styled.svg`
  [data-ethora-color-scheme='dark'] & rect[data-ethora-default-fill] {
    fill: rgba(242, 118, 107, 0.15);
  }
  [data-ethora-color-scheme='dark'] & path[data-ethora-default-stroke] {
    stroke: var(--ethora-color-danger);
  }
`;

const RemoveIconSvg = styled.svg`
  [data-ethora-color-scheme='dark'] & path {
    stroke: var(--ethora-color-danger);
  }
`;

// Globe - opens the reader-language picker (see LanguageSelectorButton) in
// the chat header.
/**
 * A compass: "discover". Deliberately not the globe, which is the language
 * selector's icon in the chat header, so the two buttons read as different
 * things when they sit next to each other.
 */
export const DiscoverIcon = ({
  color = 'var(--ethora-icon-color, #8C8C8C)',
  ...props
}) => (
  <svg
    width="22"
    height="22"
    viewBox="0 0 24 24"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    aria-hidden="true"
    {...props}
  >
    <circle cx="12" cy="12" r="9" stroke={color} strokeWidth="1.8" />
    <path
      d="M15.8 8.2L13.6 13.6L8.2 15.8L10.4 10.4L15.8 8.2Z"
      stroke={color}
      strokeWidth="1.6"
      strokeLinejoin="round"
    />
    <circle cx="12" cy="12" r="1.1" fill={color} />
  </svg>
);

export const GlobeIcon = ({
  color = 'var(--ethora-icon-color, #8C8C8C)',
  ...props
}) => (
  <svg
    width="20"
    height="20"
    viewBox="0 0 20 20"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    {...props}
  >
    <circle cx="10" cy="10" r="7.5" stroke={color} strokeWidth="1.5" />
    <path
      d="M2.5 10h15M10 2.5c2 2.1 3 4.7 3 7.5s-1 5.4-3 7.5c-2-2.1-3-4.7-3-7.5s1-5.4 3-7.5Z"
      stroke={color}
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

export const AddNewIcon = ({
  color = 'var(--ethora-icon-color, #0052CD)',
  ...props
}) => (
  <svg
    width="20"
    height="18"
    viewBox="0 0 20 18"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
  >
    <path
      d="M3.314 13.718C1.53 12.228 0.5 10.192 0.5 8.014C0.5 3.56 4.758 0 9.957 0C15.156 0 19.415 3.56 19.415 8.014C19.415 12.468 15.156 16.027 9.957 16.027C9.37233 16.027 8.79633 15.9827 8.229 15.894C7.984 15.951 7.005 16.525 5.594 17.542C5.084 17.911 4.358 17.555 4.358 16.934V14.474C3.99244 14.2479 3.64355 13.9959 3.314 13.72M8.264 14.378C8.306 14.378 8.34933 14.3813 8.394 14.388C8.91058 14.4737 9.43336 14.5165 9.957 14.516C14.349 14.516 17.864 11.577 17.864 8.014C17.864 4.451 14.349 1.513 9.957 1.513C5.567 1.513 2.05 4.452 2.05 8.014C2.05 9.737 2.871 11.359 4.323 12.573C4.68967 12.8783 5.08833 13.152 5.519 13.394C5.76 13.529 5.909 13.779 5.909 14.049V15.468C7.025 14.728 7.76 14.378 8.264 14.378Z"
      fill={color}
    />
    <path
      fillRule="evenodd"
      clipRule="evenodd"
      d="M10 4C10.4142 4 10.75 4.33579 10.75 4.75V11.75C10.75 12.1642 10.4142 12.5 10 12.5C9.58579 12.5 9.25 12.1642 9.25 11.75V4.75C9.25 4.33579 9.58579 4 10 4Z"
      fill={color}
    />
    <path
      fillRule="evenodd"
      clipRule="evenodd"
      d="M14.25 8.25C14.25 8.66421 13.9142 9 13.5 9L6.5 9C6.08579 9 5.75 8.66421 5.75 8.25C5.75 7.83579 6.08579 7.5 6.5 7.5L13.5 7.5C13.9142 7.5 14.25 7.83579 14.25 8.25Z"
      fill={color}
    />
  </svg>
);

export const AttachIcon = ({
  color = 'var(--ethora-icon-color, #0052CD)',
  bgcolor = 'white',
  ...props
}: any) => (
  <svg
    width="70"
    height="70"
    viewBox="0 0 70 70"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    {...props}
  >
    <rect width="70" height="70" rx="15" fill={bgcolor} />
    <path
      fillRule="evenodd"
      clipRule="evenodd"
      d="M49.48 41.6157C49.8652 47.0571 44.6303 51.2108 39.3185 49.6786L38.7356 49.5105C37.4141 49.1293 36.2085 48.4328 35.2255 47.4827L20.6837 33.4269C20.4421 33.1934 20.4383 32.8111 20.6753 32.573C20.9122 32.3349 21.3001 32.3312 21.5417 32.5647L36.0835 46.6205C36.9226 47.4316 37.9518 48.0261 39.0798 48.3515L39.6627 48.5197C44.1556 49.8156 48.5834 46.3022 48.2576 41.6998C48.1476 40.1465 47.486 38.6809 46.389 37.5604L32.0772 22.9428C31.673 22.53 31.2005 22.1881 30.68 21.9315L30.2462 21.7178C27.0351 20.1355 23.257 22.4367 23.257 25.9748C23.257 27.2208 23.7528 28.4171 24.6379 29.3068L37.7977 42.5356C38.1172 42.8568 38.5165 43.0908 38.9555 43.2145C40.457 43.6372 42.0009 42.6866 42.2721 41.1721C42.4213 40.3387 42.1485 39.486 41.5414 38.8876L29.2569 26.7809C29.0176 26.5451 29.0176 26.1628 29.2569 25.927C29.4962 25.6912 29.8841 25.6912 30.1233 25.927L42.4078 38.0336C43.2977 38.9107 43.6975 40.1605 43.4788 41.382C43.0811 43.603 40.8182 44.9949 38.6189 44.3756C37.9759 44.1946 37.391 43.8518 36.9227 43.381L23.7629 30.1522C22.6532 29.0368 22.0317 27.5369 22.0317 25.9748C22.0317 21.539 26.7684 18.6539 30.7942 20.6377L31.228 20.8514C31.8729 21.1692 32.4583 21.5929 32.9589 22.1043L47.2707 36.7218C48.5678 38.0466 49.35 39.7793 49.48 41.6157Z"
      fill={color}
      stroke={color}
    />
  </svg>
);

// Same 70x70 frame as AttachIcon so the composer's icon buttons line up
// without per-icon sizing. Stroke-only face, tinted through the shared
// icon token like every other composer icon.
export const EmojiIcon = ({
  color = 'var(--ethora-icon-color, #0052CD)',
  bgcolor = 'white',
  ...props
}: any) => (
  <svg
    width="70"
    height="70"
    viewBox="0 0 70 70"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    {...props}
  >
    <rect width="70" height="70" rx="15" fill={bgcolor} />
    <circle cx="35" cy="35" r="14" stroke={color} strokeWidth="1.6" />
    <circle cx="30" cy="31" r="1.7" fill={color} />
    <circle cx="40" cy="31" r="1.7" fill={color} />
    <path
      d="M28.5 39C29.9 41.6 32.2 43 35 43C37.8 43 40.1 41.6 41.5 39"
      stroke={color}
      strokeWidth="1.6"
      strokeLinecap="round"
    />
  </svg>
);

export const CloseIcon = ({
  color = 'var(--ethora-icon-color, #000000)',
  ...props
}: any) => (
  <svg
    width="800px"
    height="800px"
    viewBox="-0.5 0 25 25"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    {...props}
  >
    <path
      d="M3 21.32L21 3.32001"
      stroke={color}
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path
      d="M3 3.32001L21 21.32"
      stroke={color}
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

export const DownloadIcon = ({
  color = 'var(--ethora-icon-color, #1C274C)',
  ...props
}: any) => (
  <svg
    width="800px"
    height="800px"
    viewBox="0 0 24 24"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    {...props}
  >
    <path
      d="M12.5535 16.5061C12.4114 16.6615 12.2106 16.75 12 16.75C11.7894 16.75 11.5886 16.6615 11.4465 16.5061L7.44648 12.1311C7.16698 11.8254 7.18822 11.351 7.49392 11.0715C7.79963 10.792 8.27402 10.8132 8.55352 11.1189L11.25 14.0682V3C11.25 2.58579 11.5858 2.25 12 2.25C12.4142 2.25 12.75 2.58579 12.75 3V14.0682L15.4465 11.1189C15.726 10.8132 16.2004 10.792 16.5061 11.0715C16.8118 11.351 16.833 11.8254 16.5535 12.1311L12.5535 16.5061Z"
      fill={color}
    />
    <path
      d="M3.75 15C3.75 14.5858 3.41422 14.25 3 14.25C2.58579 14.25 2.25 14.5858 2.25 15V15.0549C2.24998 16.4225 2.24996 17.5248 2.36652 18.3918C2.48754 19.2919 2.74643 20.0497 3.34835 20.6516C3.95027 21.2536 4.70814 21.5125 5.60825 21.6335C6.47522 21.75 7.57754 21.75 8.94513 21.75H15.0549C16.4225 21.75 17.5248 21.75 18.3918 21.6335C19.2919 21.5125 20.0497 21.2536 20.6517 20.6516C21.2536 20.0497 21.5125 19.2919 21.6335 18.3918C21.75 17.5248 21.75 16.4225 21.75 15.0549V15C21.75 14.5858 21.4142 14.25 21 14.25C20.5858 14.25 20.25 14.5858 20.25 15C20.25 16.4354 20.2484 17.4365 20.1469 18.1919C20.0482 18.9257 19.8678 19.3142 19.591 19.591C19.3142 19.8678 18.9257 20.0482 18.1919 20.1469C17.4365 20.2484 16.4354 20.25 15 20.25H9C7.56459 20.25 6.56347 20.2484 5.80812 20.1469C5.07435 20.0482 4.68577 19.8678 4.40901 19.591C4.13225 19.3142 3.9518 18.9257 3.85315 18.1919C3.75159 17.4365 3.75 16.4354 3.75 15Z"
      fill={color}
    />
  </svg>
);

export const RecordIcon = ({
  color = 'var(--ethora-icon-color, #0052CD)',
  bgcolor = 'white',
  ...props
}: any) => (
  <svg
    width="70"
    height="70"
    viewBox="0 0 70 70"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    {...props}
  >
    <rect width="70" height="70" rx="15" fill={bgcolor} />
    <path
      fillRule="evenodd"
      clipRule="evenodd"
      d="M44.2059 35.6072C44.5208 35.7121 44.691 36.0525 44.586 36.3674L43.5196 39.5666C40.7516 47.8706 28.9659 47.7558 26.3602 39.3995L25.4112 36.3563C25.3124 36.0394 25.4892 35.7024 25.8061 35.6036C26.1229 35.5048 26.4599 35.6816 26.5588 35.9984L27.5077 39.0416C29.766 46.2838 39.9803 46.3833 42.3793 39.1865L43.4456 35.9873C43.5506 35.6724 43.891 35.5022 44.2059 35.6072Z"
      fill={color}
      stroke={color}
    />
    <path
      fillRule="evenodd"
      clipRule="evenodd"
      d="M34.3993 48.7998V45.4941H35.6014V48.7998H39.5081C39.84 48.7998 40.1091 49.0689 40.1091 49.4008C40.1091 49.7328 39.84 50.0019 39.5081 50.0019H30.4926C30.1607 50.0019 29.8916 49.7328 29.8916 49.4008C29.8916 49.0689 30.1607 48.7998 30.4926 48.7998H34.3993Z"
      fill={color}
      stroke={color}
    />
    <path
      d="M39.2585 25.9208V35.8C39.2585 37.0996 38.665 38.328 37.6469 39.1356C36.097 40.3651 33.9045 40.3651 32.3547 39.1356C31.3366 38.328 30.7431 37.0996 30.7431 35.8V25.5442C30.7431 24.1574 31.4454 22.865 32.609 22.1106C33.8983 21.2747 35.5472 21.2315 36.8785 21.9987L37.0488 22.0969C38.416 22.8848 39.2585 24.3428 39.2585 25.9208ZM31.683 20.6824C30.0355 21.7507 29.041 23.5806 29.041 25.5442V35.8C29.041 37.6191 29.8718 39.3385 31.2969 40.469C33.4663 42.19 36.5353 42.19 38.7047 40.469C40.1298 39.3385 40.9606 37.6191 40.9606 35.8V25.9208C40.9606 23.7342 39.7932 21.714 37.8987 20.6222L37.7284 20.524C35.8433 19.4377 33.5086 19.4988 31.683 20.6824Z"
      fill={color}
      stroke={color}
      strokeWidth="0.5"
    />
  </svg>
);

const PDF_ICON_FILL = '#FDECEC';
const PDF_ICON_COLOR = '#D93025';

export const PdfIcon = ({
  fill = PDF_ICON_FILL,
  color = PDF_ICON_COLOR,
  ...props
}: any) => {
  const defaultFill = fill === PDF_ICON_FILL ? '' : undefined;
  const defaultStroke = color === PDF_ICON_COLOR ? '' : undefined;
  return (
    <PdfIconSvg
      width="40"
      height="40"
      viewBox="0 0 40 40"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      {...props}
    >
      <rect
        width="40"
        height="40"
        rx="8"
        fill={fill}
        data-ethora-default-fill={defaultFill}
      />
      <path
        d="M25 15V27C25 28.1046 24.1046 29 23 29H15C13.8954 29 13 28.1046 13 27V13C13 11.8954 13.8954 11 15 11H21L25 15Z"
        stroke={color}
        data-ethora-default-stroke={defaultStroke}
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
      <path
        d="M21 11V14C21 14.5523 21.4477 15 22 15H25"
        stroke={color}
        data-ethora-default-stroke={defaultStroke}
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
      <path
        d="M16 22.5H17C17.5523 22.5 18 22.0523 18 21.5C18 20.9477 17.5523 20.5 17 20.5H16V25M20.5 20.5V25H21.5C22.0523 25 22.5 24.5523 22.5 24V21.5C22.5 20.9477 22.0523 20.5 21.5 20.5H20.5Z"
        stroke={color}
        data-ethora-default-stroke={defaultStroke}
        strokeWidth="1.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </PdfIconSvg>
  );
};

// Square 24x24 viewBox matches BellIcon/ReportIcon/LeaveIcon so the trash
// glyph renders at the same visual size next to them in the chat header menu.
// Paths are the original 28x36 drawing scaled by 2/3 and centred horizontally
// (x_new = x_old * 2/3 + 8/3, y_new = y_old * 2/3), strokeWidth scaled to
// match the new coordinate system.
export const RemoveIcon = (props: any) => (
  <RemoveIconSvg
    width="24"
    height="24"
    viewBox="0 0 24 24"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    {...props}
  >
    <path
      d="M4 8.45V17.59C4 20.39 6.28 22.66 9.08 22.66H14.92C17.73 22.66 20 20.39 20 17.59V8.45"
      stroke="#9F0000"
      strokeWidth="1.7"
      strokeLinecap="round"
    />
    <path
      d="M4 4.89H8M20 4.89H16M8 4.89V3.87C8 2.47 9.14 1.34 10.54 1.34H13.46C14.86 1.34 16 2.47 16 3.87V4.89M8 4.89H16"
      stroke="#9F0000"
      strokeWidth="1.7"
      strokeLinecap="round"
    />
    <path
      d="M9.33 10.22V17.33M14.67 10.22V17.33"
      stroke="#9F0000"
      strokeWidth="1.7"
      strokeLinecap="round"
    />
  </RemoveIconSvg>
);

// Prohibition sign (circle with a diagonal slash) for the "Block user" action
// in the chat header menu. Reads as "block" more clearly than the trash can,
// which stays reserved for destructive-delete actions elsewhere. Same 24x24
// box and danger stroke colour as the other menu icons so it lines up with
// Report/Leave/Mute visually. RemoveIconSvg's dark-mode rule targets `path`,
// so the circle and slash are drawn as paths rather than <circle>/<line>.
export const BlockIcon = (props: any) => (
  <RemoveIconSvg
    width="24"
    height="24"
    viewBox="0 0 24 24"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    {...props}
  >
    <path
      d="M3 12A9 9 0 1 1 21 12A9 9 0 1 1 3 12Z"
      stroke="#9F0000"
      strokeWidth="1.8"
    />
    <path
      d="M5.64 5.64L18.36 18.36"
      stroke="#9F0000"
      strokeWidth="1.8"
      strokeLinecap="round"
    />
  </RemoveIconSvg>
);

export const SendIcon = ({
  color = 'var(--ethora-icon-color, #0052CD)',
  bgcolor = 'white',
  ...props
}) => (
  <svg
    width="40"
    height="40"
    viewBox="0 0 40 40"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className="ethora-mirror-rtl"
    {...props}
  >
    <circle cx="20" cy="20" r="20" fill={bgcolor} />
    <path
      d="M14.1512 27.92L28.5 20.8666C28.6483 20.7941 28.7748 20.6732 28.8637 20.519C28.9526 20.3647 29 20.1839 29 19.999C29 19.8141 28.9526 19.6333 28.8637 19.4791C28.7748 19.3248 28.6483 19.204 28.5 19.1315L14.1512 12.0781C14.0269 12.0159 13.8912 11.9902 13.7561 12.0033C13.621 12.0164 13.4909 12.0678 13.3775 12.153C13.2641 12.2381 13.171 12.3543 13.1065 12.491C13.042 12.6278 13.0082 12.7807 13.0082 12.9362L13 17.2833C13 17.7548 13.3042 18.1602 13.7154 18.2168L25.3342 19.999L13.7154 21.7718C13.3042 21.8378 13 22.2433 13 22.7148L13.0082 27.0619C13.0082 27.7314 13.6085 28.1934 14.1512 27.92Z"
      fill={color}
    />
  </svg>
);

export const GoogleIcon = ({ ...props }) => (
  <svg
    width="24"
    height="24"
    viewBox="0 0 24 24"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    {...props}
  >
    <path
      fillRule="evenodd"
      clipRule="evenodd"
      d="M23.52 12.2729C23.52 11.422 23.4436 10.6038 23.3018 9.81836H12V14.4602H18.4582C18.18 15.9602 17.3345 17.2311 16.0636 18.082V21.0929H19.9418C22.2109 19.0038 23.52 15.9274 23.52 12.2729Z"
      fill="#4285F4"
    />
    <path
      fillRule="evenodd"
      clipRule="evenodd"
      d="M11.999 23.9998C15.239 23.9998 17.9554 22.9252 19.9408 21.0925L16.0627 18.0816C14.9881 18.8016 13.6136 19.2271 11.999 19.2271C8.87357 19.2271 6.22812 17.1161 5.28448 14.2798H1.27539V17.3889C3.24994 21.3107 7.30812 23.9998 11.999 23.9998Z"
      fill="#34A853"
    />
    <path
      fillRule="evenodd"
      clipRule="evenodd"
      d="M5.28545 14.2799C5.04545 13.5599 4.90909 12.7908 4.90909 11.9999C4.90909 11.209 5.04545 10.4399 5.28545 9.71993V6.61084H1.27636C0.463636 8.23084 0 10.0636 0 11.9999C0 13.9363 0.463636 15.769 1.27636 17.389L5.28545 14.2799Z"
      fill="#FBBC05"
    />
    <path
      fillRule="evenodd"
      clipRule="evenodd"
      d="M11.999 4.77273C13.7608 4.77273 15.3427 5.37818 16.5863 6.56727L20.0281 3.12545C17.9499 1.18909 15.2336 0 11.999 0C7.30812 0 3.24994 2.68909 1.27539 6.61091L5.28448 9.72C6.22812 6.88364 8.87357 4.77273 11.999 4.77273Z"
      fill="#EB4335"
    />
  </svg>
);

export const MoreIcon = ({
  color = 'var(--ethora-icon-color, #8C8C8C)',
  ...props
}) => (
  <svg
    width="24"
    height="24"
    viewBox="0 0 24 24"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
  >
    <path
      d="M12 10.875C11.7775 10.875 11.56 10.941 11.375 11.0646C11.19 11.1882 11.0458 11.3639 10.9606 11.5695C10.8755 11.775 10.8532 12.0012 10.8966 12.2195C10.94 12.4377 11.0472 12.6382 11.2045 12.7955C11.3618 12.9528 11.5623 13.06 11.7805 13.1034C11.9988 13.1468 12.225 13.1245 12.4305 13.0394C12.6361 12.9542 12.8118 12.81 12.9354 12.625C13.059 12.44 13.125 12.2225 13.125 12C13.125 11.7016 13.0065 11.4155 12.7955 11.2045C12.5845 10.9935 12.2984 10.875 12 10.875ZM13.125 5.625C13.125 5.8475 13.059 6.06501 12.9354 6.25002C12.8118 6.43502 12.6361 6.57922 12.4305 6.66436C12.225 6.74951 11.9988 6.77179 11.7805 6.72838C11.5623 6.68498 11.3618 6.57783 11.2045 6.42049C11.0472 6.26316 10.94 6.06271 10.8966 5.84448C10.8532 5.62625 10.8755 5.40005 10.9606 5.19448C11.0458 4.98892 11.19 4.81321 11.375 4.6896C11.56 4.56598 11.7775 4.5 12 4.5C12.2984 4.5 12.5845 4.61853 12.7955 4.82951C13.0065 5.04048 13.125 5.32663 13.125 5.625ZM13.125 18.375C13.125 18.5975 13.059 18.815 12.9354 19C12.8118 19.185 12.6361 19.3292 12.4305 19.4144C12.225 19.4995 11.9988 19.5218 11.7805 19.4784C11.5623 19.435 11.3618 19.3278 11.2045 19.1705C11.0472 19.0132 10.94 18.8127 10.8966 18.5945C10.8532 18.3762 10.8755 18.15 10.9606 17.9445C11.0458 17.7389 11.19 17.5632 11.375 17.4396C11.56 17.316 11.7775 17.25 12 17.25C12.2984 17.25 12.5845 17.3685 12.7955 17.5795C13.0065 17.7905 13.125 18.0766 13.125 18.375Z"
      fill={color}
    />
  </svg>
);

export const SearchIcon = ({
  color = 'var(--ethora-icon-color, #8C8C8C)',
  ...props
}) => (
  <svg
    width="24"
    height="24"
    viewBox="0 0 24 24"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
  >
    <path
      d="M16.2828 14.7834C16.1018 14.602 15.8559 14.5 15.5996 14.5H15.3265C15.2517 14.5 15.1799 14.471 15.1262 14.4192C15.0161 14.313 15.0085 14.1397 15.1033 14.0197C15.9791 12.9107 16.5 11.5127 16.5 10C16.5 6.41 13.59 3.5 10 3.5C6.41 3.5 3.5 6.41 3.5 10C3.5 13.59 6.41 16.5 10 16.5C11.5127 16.5 12.9107 15.9791 14.0197 15.1033C14.1397 15.0085 14.313 15.0161 14.4192 15.1262C14.471 15.1799 14.5 15.2517 14.5 15.3265V15.5996C14.5 15.8559 14.602 16.1018 14.7834 16.2828L18.7543 20.2457C19.1662 20.6569 19.8334 20.6566 20.245 20.245C20.6566 19.8334 20.6569 19.1662 20.2457 18.7543L16.2828 14.7834ZM10 14.5C7.51 14.5 5.5 12.49 5.5 10C5.5 7.51 7.51 5.5 10 5.5C12.49 5.5 14.5 7.51 14.5 10C14.5 12.49 12.49 14.5 10 14.5Z"
      fill={color}
    />
  </svg>
);

export const VideoCallIcon = ({ color = '#FFFFFF', ...props }) => (
  <svg
    width="20"
    height="20"
    viewBox="0 0 24 24"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    {...props}
  >
    <path
      d="M16 10.5V6.5C16 5.67 15.33 5 14.5 5H4.5C3.67 5 3 5.67 3 6.5V17.5C3 18.33 3.67 19 4.5 19H14.5C15.33 19 16 18.33 16 17.5V13.5L21 17V7L16 10.5Z"
      fill={color}
    />
  </svg>
);

export const CalendarIcon = ({ color = 'currentColor', ...props }) => (
  <svg
    width="20"
    height="20"
    viewBox="0 0 24 24"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    {...props}
  >
    <path
      d="M19 4h-1V2h-2v2H8V2H6v2H5C3.89 4 3 4.9 3 6v14c0 1.1.89 2 2 2h14c1.1 0 2-.9 2-2V6c0-1.1-.9-2-2-2Zm0 16H5V10h14v10ZM5 8V6h14v2H5Zm2 4h5v5H7v-5Z"
      fill={color}
    />
  </svg>
);

export const AudioCallIcon = ({ color = '#FFFFFF', ...props }) => (
  <svg
    width="20"
    height="20"
    viewBox="0 0 24 24"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    {...props}
  >
    <path
      d="M6.62 10.79a15.05 15.05 0 0 0 6.59 6.59l2.2-2.2a1 1 0 0 1 1.02-.24c1.12.37 2.33.57 3.57.57a1 1 0 0 1 1 1V20a1 1 0 0 1-1 1A17 17 0 0 1 3 4a1 1 0 0 1 1-1h3.5a1 1 0 0 1 1 1c0 1.24.2 2.45.57 3.57a1 1 0 0 1-.24 1.02l-2.2 2.2Z"
      fill={color}
    />
  </svg>
);

// Classic "hang up" glyph - phone receiver tilted down-right with motion
// ticks, the universal end-call symbol. Use this instead of a rotated
// leave/arrow icon for call controls.
export const HangUpIcon = ({ color = '#FFFFFF', ...props }) => (
  <svg
    width="24"
    height="24"
    viewBox="0 0 24 24"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    {...props}
  >
    <path
      d="M12 9c-1.6 0-3.15.25-4.6.7v3.1c0 .39-.23.74-.56.9-.98.49-1.87 1.12-2.66 1.85a.999.999 0 0 1-1.41-.03L.29 13.08a.999.999 0 0 1 0-1.41C3.34 8.78 7.46 7 12 7s8.66 1.78 11.71 4.67c.39.38.39 1.01.01 1.4l-2.48 2.43a.999.999 0 0 1-1.41.03 11.6 11.6 0 0 0-2.66-1.85.998.998 0 0 1-.56-.9V9.7C15.15 9.25 13.6 9 12 9Z"
      fill={color}
    />
  </svg>
);

export const ReferalsIcon = ({
  color = 'var(--ethora-icon-color, #8C8C8C)',
  ...props
}) => (
  <svg
    width="400"
    height="240"
    viewBox="0 0 400 240"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    xmlnsXlink="http://www.w3.org/1999/xlink"
    {...props}
  >
    <rect width="400" height="240" fill="url(#pattern0_1446_107942)" />
    <defs>
      <pattern
        id="pattern0_1446_107942"
        patternContentUnits="objectBoundingBox"
        width="1"
        height="1"
      >
        <use
          xlinkHref="#image0_1446_107942"
          transform="matrix(0.000403272 0 0 0.000674933 -0.000259249 -0.0209205)"
        />
      </pattern>
      <image
        id="image0_1446_107942"
        width="2481"
        height="1578"
        xlinkHref="data:image/png;base64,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CCNiAwAAAAAAAAAAIIyIDQAAAAAAAAAAgDAiNgAAAAAAAAAAAMKI2AAAAAAAAAAAAAgjYgMAAAAAAAAAACCMiA0AAAAAAAAAAIAwIjYAAAAAAAAAAADCiNgAAAAAAAAAAAAII2IDAAAAAAAAAAAgjIgNAAAAAAAAAACAMCI2AAAAAAAAAAAAwojYAAAAAAAAAAAACCNiAwAAAAAAAAAAIIyIDQAAAAAAAAAAgDAiNgAAAAAAAAAAAMKI2AAAAAAAAAAAAAgjYgMAAAAAAAAAACCMiA0AAAAAAAAAAIAwIjYAAAAAAAAAAADCiNgAAAAAAAAAAAAII2IDAAAAAAAAAAAgjIgNAAAAAAAAAACAMCI2AAAAAAAAAAAAwojYAAAAAAAAAAAACCNiAwAAAAAAAAAAIIyIDQAAAAAAAAAAgDAiNgAAAAAAAAAAAMKI2AAAAAAAAAAAAAgjYgMAAAAAAAAAACCMiA0AAAAAAAAAAIAwIjYAAAAAAAAAAADCiNgAAAAAAAAAAAAII2IDAAAAAAAAAAAgjIgNAAAAAAAAAACAMCI2AAAAAAAAAAAAwojYAAAAAAAAAAAACCNiAwAAAAAAAAAAIIyIDQAAAAAAAAAAgDAiNgAAAAAAAAAAAMKI2AAAAAAAAAAAAAgjYgMAAAAAAAAAACCMiA0AAAAAAAAAAIAwIjYAAAAAAAAAAADCiNgAAAAAAAAAAAAII2IDAAAAAAAAAAAgjIgNAAAAAAAAAACAMCI2AAAAAAAAAAAAwojYAAAAAAAAAAAACCNiAwAAAAAAAAAAIIyIDQAAAAAAAAAAgDAiNgAAAAAAAAAAAMKI2AAAAAAAAAAAAAgjYgMAAAAAAAAAACCMiA0AAAAAAAAAAIAwIjYAAAAAAAAAAADCiNgAAAAAAAAAAACIkVL6Hw8Vi2FZgyuVAAAAAElFTkSuQmCC"
      />
    </defs>
  </svg>
);

export const ReportIcon = ({
  color = 'var(--ethora-icon-color, #8C8C8C)',
  ...props
}) => (
  <svg
    width="24"
    height="24"
    viewBox="0 0 24 24"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    {...props}
  >
    <path
      d="M12 22C17.5228 22 22 17.5228 22 12C22 6.47715 17.5228 2 12 2C6.47715 2 2 6.47715 2 12C2 17.5228 6.47715 22 12 22Z"
      stroke="#9F0000"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path
      d="M12 7V13M12 16H12.01"
      stroke="#9F0000"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

export const BellIcon = ({
  color = 'var(--ethora-icon-color, #8C8C8C)',
  ...props
}) => (
  <svg
    width="24"
    height="24"
    viewBox="0 0 24 24"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    {...props}
  >
    <path
      d="M18 16V11C18 7.93 16.37 5.36 13.5 4.68V4C13.5 3.17 12.83 2.5 12 2.5C11.17 2.5 10.5 3.17 10.5 4V4.68C7.63 5.36 6 7.92 6 11V16L4 18V19H20V18L18 16Z"
      fill={color}
    />
    <path
      d="M12 22C13.1 22 14 21.1 14 20H10C10 21.1 10.9 22 12 22Z"
      fill={color}
    />
  </svg>
);

// Bell-off / muted state: same bell glyph, dimmed, with a diagonal slash -
// the room list, chat header menu and room profile all use this to mark a
// room the user has muted notifications for.
export const BellOffIcon = ({
  color = 'var(--ethora-icon-color, #8C8C8C)',
  ...props
}) => (
  <svg
    width="24"
    height="24"
    viewBox="0 0 24 24"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    {...props}
  >
    <path
      d="M18 16V11C18 7.93 16.37 5.36 13.5 4.68V4C13.5 3.17 12.83 2.5 12 2.5C11.17 2.5 10.5 3.17 10.5 4V4.68C7.63 5.36 6 7.92 6 11V16L4 18V19H20V18L18 16Z"
      fill={color}
      opacity="0.5"
    />
    <path
      d="M12 22C13.1 22 14 21.1 14 20H10C10 21.1 10.9 22 12 22Z"
      fill={color}
    />
    <path
      d="M3 3L21 21"
      stroke={color}
      strokeWidth="1.8"
      strokeLinecap="round"
    />
  </svg>
);

export const DeleteIcon = ({
  fill = '#E53935',
  color = '#8C8C8C',
  width = 24,
  height = 24,
  ...props
}) => (
  <svg
    width={width}
    height={height}
    viewBox="0 0 24 24"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    {...props}
  >
    <path
      d="M7 4C7 3.46957 7.21071 2.96086 7.58579 2.58579C7.96086 2.21071 8.46957 2 9 2H15C15.5304 2 16.0391 2.21071 16.4142 2.58579C16.7893 2.96086 17 3.46957 17 4V6H21C21.2652 6 21.5196 6.10536 21.7071 6.29289C21.8946 6.48043 22 6.73478 22 7C22 7.26522 21.8946 7.51957 21.7071 7.70711C21.5196 7.89464 21.2652 8 21 8H19.931L19.064 20.142C19.0281 20.6466 18.8023 21.1188 18.4321 21.4636C18.0619 21.8083 17.5749 22 17.069 22H6.93C6.42414 22 5.93707 21.8083 5.56688 21.4636C5.1967 21.1188 4.97092 20.6466 4.935 20.142L4.07 8H3C2.73478 8 2.48043 7.89464 2.29289 7.70711C2.10536 7.51957 2 7.26522 2 7C2 6.73478 2.10536 6.48043 2.29289 6.29289C2.48043 6.10536 2.73478 6 3 6H7V4ZM9 6H15V4H9V6ZM6.074 8L6.931 20H17.07L17.927 8H6.074ZM10 10C10.2652 10 10.5196 10.1054 10.7071 10.2929C10.8946 10.4804 11 10.7348 11 11V17C11 17.2652 10.8946 17.5196 10.7071 17.7071C10.5196 17.8946 10.2652 18 10 18C9.73478 18 9.48043 17.8946 9.29289 17.7071C9.10536 17.5196 9 17.2652 9 17V11C9 10.7348 9.10536 10.4804 9.29289 10.2929C9.48043 10.1054 9.73478 10 10 10ZM14 10C14.2652 10 14.5196 10.1054 14.7071 10.2929C14.8946 10.4804 15 10.7348 15 11V17C15 17.2652 14.8946 17.5196 14.7071 17.7071C14.5196 17.8946 14.2652 18 14 18C13.7348 18 13.4804 17.8946 13.2929 17.7071C13.1054 17.5196 13 17.2652 13 17V11C13 10.7348 13.1054 10.4804 13.2929 10.2929C13.4804 10.1054 13.7348 10 14 10Z"
      fill={fill}
    />
  </svg>
);

export const CopyIcon = ({
  color = 'var(--ethora-icon-color, #8C8C8C)',
  ...props
}) => (
  <svg
    width="24"
    height="24"
    viewBox="0 0 24 24"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    {...props}
  >
    <path
      d="M8 4V16C8 16.5304 8.21071 17.0391 8.58579 17.4142C8.96086 17.7893 9.46957 18 10 18H18C18.5304 18 19.0391 17.7893 19.4142 17.4142C19.7893 17.0391 20 16.5304 20 16V7.242C20 6.97556 19.9467 6.71181 19.8433 6.46624C19.7399 6.22068 19.5885 5.99824 19.398 5.812L16.083 2.57C15.7094 2.20466 15.2076 2.00007 14.685 2H10C9.46957 2 8.96086 2.21071 8.58579 2.58579C8.21071 2.96086 8 3.46957 8 4Z"
      stroke={color}
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path
      d="M16 18V20C16 20.5304 15.7893 21.0391 15.4142 21.4142C15.0391 21.7893 14.5304 22 14 22H6C5.46957 22 4.96086 21.7893 4.58579 21.4142C4.21071 21.0391 4 20.5304 4 20V9C4 8.46957 4.21071 7.96086 4.58579 7.58579C4.96086 7.21071 5.46957 7 6 7H8"
      stroke={color}
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

export const ReplyIcon = ({
  color = 'var(--ethora-icon-color, #8C8C8C)',
  ...props
}) => (
  <svg
    width="24"
    height="24"
    viewBox="0 0 24 24"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className="ethora-mirror-rtl"
    {...props}
  >
    <path
      d="M9.89797 7.51968C9.9311 7.5051 9.96737 7.49907 10.0034 7.50217C10.0395 7.50526 10.0742 7.51737 10.1044 7.53738C10.1346 7.55739 10.1592 7.58467 10.1761 7.6167C10.193 7.64873 10.2015 7.68448 10.201 7.72068V9.45018C10.201 9.6491 10.28 9.83986 10.4206 9.98051C10.5613 10.1212 10.7521 10.2002 10.951 10.2002C11.9515 10.2002 13.9705 10.2077 15.901 11.4332C17.377 12.3692 18.886 14.0732 19.7935 17.2472C18.2635 15.7727 16.516 14.9732 14.986 14.5487C14.0456 14.2884 13.0791 14.1345 12.1045 14.0897C11.7056 14.0709 11.3059 14.0749 10.9075 14.1017H10.888L10.8805 14.1032L10.951 14.8502L10.876 14.1032C10.6908 14.1218 10.5192 14.2085 10.3945 14.3466C10.2698 14.4846 10.2008 14.6641 10.201 14.8502V16.5797C10.201 16.7417 10.036 16.8437 9.89797 16.7807L3.92197 12.3812L3.85897 12.3392C3.82635 12.3196 3.79936 12.2919 3.78063 12.2588C3.76189 12.2256 3.75204 12.1882 3.75204 12.1502C3.75204 12.1121 3.76189 12.0747 3.78063 12.0416C3.79936 12.0085 3.82635 11.9808 3.85897 11.9612L3.92197 11.9192L9.89797 7.51968ZM11.701 15.5792C11.804 15.5792 11.9155 15.5822 12.0355 15.5882C12.6865 15.6182 13.5865 15.7172 14.5855 15.9947C16.5745 16.5467 18.9295 17.7977 20.4955 20.6147C20.5802 20.7667 20.7151 20.8846 20.8771 20.9481C21.0392 21.0116 21.2183 21.0167 21.3837 20.9626C21.5492 20.9086 21.6907 20.7986 21.7839 20.6517C21.8772 20.5047 21.9165 20.3299 21.895 20.1572C21.199 14.5922 19.066 11.6642 16.705 10.1672C14.8375 8.98218 12.9145 8.75418 11.701 8.71068V7.72068C11.7011 7.41179 11.6179 7.10858 11.46 6.84305C11.3022 6.57753 11.0756 6.35953 10.8042 6.21207C10.5327 6.06461 10.2265 5.99314 9.91788 6.00522C9.60922 6.01729 9.30954 6.11246 9.05047 6.28068L3.05947 10.6907C2.81179 10.8453 2.60753 11.0604 2.46591 11.3157C2.3243 11.571 2.25 11.8582 2.25 12.1502C2.25 12.4422 2.3243 12.7293 2.46591 12.9847C2.60753 13.24 2.81179 13.4551 3.05947 13.6097L9.05047 18.0197C9.30954 18.1879 9.60922 18.2831 9.91788 18.2951C10.2265 18.3072 10.5327 18.2358 10.8042 18.0883C11.0756 17.9408 11.3022 17.7228 11.46 17.4573C11.6179 17.1918 11.7011 16.8886 11.701 16.5797V15.5792Z"
      fill={color}
    />
  </svg>
);

export const SendCoinIcon = ({
  color = 'var(--ethora-icon-color, #8C8C8C)',
  ...props
}) => (
  <svg
    width="24"
    height="24"
    viewBox="0 0 24 24"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    {...props}
  >
    <circle
      cx="12"
      cy="12"
      r="8.7"
      fill="url(#paint0_linear_846_13863)"
      stroke="#DB8828"
      strokeWidth="0.6"
    />
    <path
      d="M14.9181 8.98771H15.0681V8.83771V7.37825V7.22825H14.9181H13.2438V6.40527V6.25527H13.0938H11.391H11.241V6.40527V7.22825H8.59375H8.23162L8.48768 7.48431L12.8816 11.8782L8.48768 16.2722L8.23162 16.5282H8.59375H11.241V17.5945V17.7445H11.391H13.0938H13.2438V17.5945V16.5282H14.9181H15.0681V16.3782V14.9188V14.7688H14.9181H12.5943L15.2695 11.9821L15.3693 11.8782L15.2695 11.7744L12.5943 8.98771H14.9181Z"
      fill="white"
      stroke="#DB8828"
      strokeWidth="0.3"
    />
    <defs>
      <linearGradient
        id="paint0_linear_846_13863"
        x1="19"
        y1="6.5"
        x2="4.5"
        y2="17.5"
        gradientUnits="userSpaceOnUse"
      >
        <stop stop-color="#FFD100" />
        <stop offset="0.505208" stop-color="#FB8E3A" />
        <stop offset="1" stop-color="#FFD100" />
      </linearGradient>
    </defs>
  </svg>
);

export const PlayIcon = ({ color = '#fff', ...props }) => (
  <svg
    width="24"
    height="24"
    viewBox="0 0 24 24"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    {...props}
  >
    <path
      d="M18.394 13.045L8.8495 18.583C8.0395 19.0525 7 18.484 7 17.5375V6.46155C7 5.51655 8.038 4.94655 8.8495 5.41755L18.394 10.9555C18.5783 11.0607 18.7314 11.2128 18.8379 11.3963C18.9445 11.5797 19.0006 11.7881 19.0006 12.0003C19.0006 12.2125 18.9445 12.4209 18.8379 12.6043C18.7314 12.7878 18.5783 12.9399 18.394 13.045Z"
      fill="white"
    />
  </svg>
);

export const PauseIcon = ({ color = '#fff', ...props }) => (
  <svg
    width="24"
    height="24"
    viewBox="0 0 24 24"
    fill={color}
    xmlns="http://www.w3.org/2000/svg"
    {...props}
  >
    <path
      d="M18.5 6.16667V17.8333C18.5 18.1428 18.3755 18.4395 18.1539 18.6583C17.9322 18.8771 17.6316 19 17.3182 19H14.3636C14.0502 19 13.7496 18.8771 13.528 18.6583C13.3063 18.4395 13.1818 18.1428 13.1818 17.8333V6.16667C13.1818 5.85725 13.3063 5.5605 13.528 5.34171C13.7496 5.12292 14.0502 5 14.3636 5H17.3182C17.6316 5 17.9322 5.12292 18.1539 5.34171C18.3755 5.5605 18.5 5.85725 18.5 6.16667ZM9.63636 5H6.68182C6.36838 5 6.06778 5.12292 5.84615 5.34171C5.62451 5.5605 5.5 5.85725 5.5 6.16667V17.8333C5.5 18.1428 5.62451 18.4395 5.84615 18.6583C6.06778 18.8771 6.36838 19 6.68182 19H9.63636C9.9498 19 10.2504 18.8771 10.472 18.6583C10.6937 18.4395 10.8182 18.1428 10.8182 17.8333V6.16667C10.8182 5.85725 10.6937 5.5605 10.472 5.34171C10.2504 5.12292 9.9498 5 9.63636 5Z"
      fill="white"
    />
  </svg>
);

export const AddPhotoIcon = ({ color = '#fff', ...props }) => (
  <svg
    width="120"
    height="120"
    viewBox="0 0 120 120"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    {...props}
  >
    <path
      d="M0 60C0 26.8629 26.8629 0 60 0C93.1371 0 120 26.8629 120 60C120 93.1371 93.1371 120 60 120C26.8629 120 0 93.1371 0 60Z"
      fill="url(#paint0_linear_1451_125720)"
    />
    <path
      d="M71 59.9999C73.9174 59.9999 76.7153 61.1588 78.7782 63.2217C80.8411 65.2846 82 68.0825 82 70.9999C82 73.9172 80.8411 76.7151 78.7782 78.778C76.7153 80.8409 73.9174 81.9999 71 81.9999C68.0826 81.9999 65.2847 80.8409 63.2218 78.778C61.1589 76.7151 60 73.9172 60 70.9999C60 68.0825 61.1589 65.2846 63.2218 63.2217C65.2847 61.1588 68.0826 59.9999 71 59.9999ZM71 63.9999L70.82 64.0159C70.6202 64.0524 70.4362 64.1488 70.2926 64.2925C70.149 64.4361 70.0525 64.6201 70.016 64.8199L70 64.9999V69.9999H64.996L64.816 70.0179C64.6162 70.0544 64.4322 70.1508 64.2886 70.2945C64.145 70.4381 64.0485 70.622 64.012 70.8219L63.996 71.0019L64.012 71.1819C64.0485 71.3817 64.145 71.5656 64.2886 71.7092C64.4322 71.8529 64.6162 71.9494 64.816 71.9859L64.996 72.0019H70V77.0079L70.016 77.1879C70.0525 77.3877 70.149 77.5716 70.2926 77.7152C70.4362 77.8589 70.6202 77.9554 70.82 77.9919L71 78.0079L71.18 77.9919C71.3798 77.9554 71.5638 77.8589 71.7074 77.7152C71.851 77.5716 71.9475 77.3877 71.984 77.1879L72 77.0079V71.9999H77.008L77.188 71.9859C77.3878 71.9494 77.5718 71.8529 77.7154 71.7092C77.859 71.5656 77.9555 71.3817 77.992 71.1819L78.008 71.0019L77.992 70.8219C77.9554 70.6218 77.8586 70.4376 77.7146 70.294C77.5706 70.1503 77.3862 70.054 77.186 70.0179L77.006 70.0019H72V65.0019L71.984 64.8219C71.9479 64.6217 71.8515 64.4373 71.7079 64.2933C71.5642 64.1493 71.3801 64.0525 71.18 64.0159L71 63.9999ZM63.85 41.0079C64.6341 41.0078 65.4046 41.2126 66.0852 41.602C66.7657 41.9914 67.3327 42.5519 67.73 43.2279L69.358 46.0019H73.5C75.2236 46.0019 76.8766 46.6864 78.0955 47.905C79.3144 49.1235 79.9995 50.7763 80 52.4999V61.6199C79.1082 60.7629 78.0987 60.0376 77.002 59.4659L77 52.4999C77 51.5716 76.6312 50.6814 75.9749 50.025C75.3185 49.3686 74.4283 48.9999 73.5 48.9999H68.5C68.2385 49 67.9816 48.9318 67.7546 48.802C67.5276 48.6722 67.3385 48.4853 67.206 48.2599L65.142 44.7459C65.0097 44.5207 64.8209 44.334 64.5943 44.2042C64.3677 44.0745 64.1111 44.0061 63.85 44.0059H56.244C56.0251 44.006 55.809 44.0541 55.6106 44.1467C55.4123 44.2393 55.2367 44.3742 55.096 44.5419L54.966 44.7219L52.78 48.2839C52.646 48.5025 52.4581 48.6831 52.2343 48.8085C52.0106 48.9338 51.7585 48.9997 51.502 48.9999H46.502C46.0422 48.9996 45.5869 49.0899 45.162 49.2657C44.7371 49.4415 44.351 49.6992 44.0258 50.0243C43.7006 50.3493 43.4426 50.7352 43.2666 51.16C43.0906 51.5848 43 52.0401 43 52.4999V71.4999C43 73.4319 44.568 74.9999 46.5 74.9999H58.626C58.972 76.0659 59.45 77.0739 60.044 77.9999H46.5C44.7761 77.9999 43.1228 77.315 41.9038 76.0961C40.6848 74.8771 40 73.2238 40 71.4999V52.4999C40 50.776 40.6848 49.1227 41.9038 47.9037C43.1228 46.6847 44.7761 45.9999 46.5 45.9999H50.66L52.41 43.1519C52.8124 42.4963 53.3761 41.9548 54.0473 41.5791C54.7185 41.2034 55.4748 41.0061 56.244 41.0059L63.85 41.0079ZM60 51.9999C61.9029 51.9991 63.757 52.6015 65.2961 53.7205C66.8351 54.8395 67.9799 56.4175 68.566 58.2279C67.5633 58.4199 66.608 58.7192 65.7 59.1259C65.2568 57.7678 64.3433 56.6125 63.1241 55.8679C61.9049 55.1233 60.46 54.8383 59.0494 55.0643C57.6388 55.2902 56.3551 56.0122 55.4294 57.1003C54.5038 58.1885 53.9969 59.5713 54 60.9999C54 63.8599 56 66.2499 58.676 66.8539C58.3568 67.8047 58.1488 68.7892 58.056 69.7879C55.8958 69.3036 53.9897 68.0404 52.7021 66.2395C51.4145 64.4386 50.8357 62.2265 51.0762 60.0257C51.3168 57.825 52.3598 55.7901 54.006 54.3099C55.6523 52.8297 57.7862 52.008 60 52.0019"
      fill="white"
    />
    <defs>
      <linearGradient
        id="paint0_linear_1451_125720"
        x1="105"
        y1="99"
        x2="7.99999"
        y2="31"
        gradientUnits="userSpaceOnUse"
      >
        <stop stopColor="#0052CD" />
        <stop offset="1" stopColor="#99B4E6" />
      </linearGradient>
    </defs>
  </svg>
);

export const BurgerMenuIcon = ({
  color = 'var(--ethora-icon-color, #8C8C8C)',
  ...props
}) => (
  <svg
    width="24"
    height="24"
    viewBox="0 0 24 24"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    {...props}
  >
    <path
      d="M3 6H21M3 12H15M3 18H21"
      stroke={color}
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

export const LeaveIcon = ({ color = '#9F0000', ...props }) => (
  <svg
    width="24"
    height="24"
    viewBox="0 0 24 24"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className="ethora-mirror-rtl"
    {...props}
  >
    <path
      d="M14 8V6C14 5.46957 13.7893 4.96086 13.4142 4.58579C13.0391 4.21071 12.5304 4 12 4H5C4.46957 4 3.96086 4.21071 3.58579 4.58579C3.21071 4.96086 3 5.46957 3 6V18C3 18.5304 3.21071 19.0391 3.58579 19.4142C3.96086 19.7893 4.46957 20 5 20H12C12.5304 20 13.0391 19.7893 13.4142 19.4142C13.7893 19.0391 14 18.5304 14 18V16"
      stroke={color}
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path
      d="M9 12H21M21 12L18 9M21 12L18 15"
      stroke={color}
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

export const BackIcon = ({
  color = 'var(--ethora-icon-color, #8C8C8C)',
  ...props
}) => (
  <svg
    width="24"
    height="24"
    viewBox="0 0 24 24"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className="ethora-mirror-rtl"
    {...props}
  >
    <path
      d="M5 12H19M5 12L9 8M5 12L9 16"
      stroke={color}
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

export const QrIcon = ({
  color = 'var(--ethora-icon-color, #8C8C8C)',
  ...props
}) => (
  <svg
    width="24"
    height="24"
    viewBox="0 0 24 24"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    {...props}
  >
    <path
      d="M9.75 3.75H5.25C4.85218 3.75 4.47064 3.90804 4.18934 4.18934C3.90804 4.47064 3.75 4.85218 3.75 5.25V9.75C3.75 10.1478 3.90804 10.5294 4.18934 10.8107C4.47064 11.092 4.85218 11.25 5.25 11.25H9.75C10.1478 11.25 10.5294 11.092 10.8107 10.8107C11.092 10.5294 11.25 10.1478 11.25 9.75V5.25C11.25 4.85218 11.092 4.47064 10.8107 4.18934C10.5294 3.90804 10.1478 3.75 9.75 3.75ZM9.75 9.75H5.25V5.25H9.75V9.75ZM9.75 12.75H5.25C4.85218 12.75 4.47064 12.908 4.18934 13.1893C3.90804 13.4706 3.75 13.8522 3.75 14.25V18.75C3.75 19.1478 3.90804 19.5294 4.18934 19.8107C4.47064 20.092 4.85218 20.25 5.25 20.25H9.75C10.1478 20.25 10.5294 20.092 10.8107 19.8107C11.092 19.5294 11.25 19.1478 11.25 18.75V14.25C11.25 13.8522 11.092 13.4706 10.8107 13.1893C10.5294 12.908 10.1478 12.75 9.75 12.75ZM9.75 18.75H5.25V14.25H9.75V18.75ZM18.75 3.75H14.25C13.8522 3.75 13.4706 3.90804 13.1893 4.18934C12.908 4.47064 12.75 4.85218 12.75 5.25V9.75C12.75 10.1478 12.908 10.5294 13.1893 10.8107C13.4706 11.092 13.8522 11.25 14.25 11.25H18.75C19.1478 11.25 19.5294 11.092 19.8107 10.8107C20.092 10.5294 20.25 10.1478 20.25 9.75V5.25C20.25 4.85218 20.092 4.47064 19.8107 4.18934C19.5294 3.90804 19.1478 3.75 18.75 3.75ZM18.75 9.75H14.25V5.25H18.75V9.75ZM12.75 16.5V13.5C12.75 13.3011 12.829 13.1103 12.9697 12.9697C13.1103 12.829 13.3011 12.75 13.5 12.75C13.6989 12.75 13.8897 12.829 14.0303 12.9697C14.171 13.1103 14.25 13.3011 14.25 13.5V16.5C14.25 16.6989 14.171 16.8897 14.0303 17.0303C13.8897 17.171 13.6989 17.25 13.5 17.25C13.3011 17.25 13.1103 17.171 12.9697 17.0303C12.829 16.8897 12.75 16.6989 12.75 16.5ZM20.25 15C20.25 15.1989 20.171 15.3897 20.0303 15.5303C19.8897 15.671 19.6989 15.75 19.5 15.75H17.25V19.5C17.25 19.6989 17.171 19.8897 17.0303 20.0303C16.8897 20.171 16.6989 20.25 16.5 20.25H13.5C13.3011 20.25 13.1103 20.171 12.9697 20.0303C12.829 19.8897 12.75 19.6989 12.75 19.5C12.75 19.3011 12.829 19.1103 12.9697 18.9697C13.1103 18.829 13.3011 18.75 13.5 18.75H15.75V13.5C15.75 13.3011 15.829 13.1103 15.9697 12.9697C16.1103 12.829 16.3011 12.75 16.5 12.75C16.6989 12.75 16.8897 12.829 17.0303 12.9697C17.171 13.1103 17.25 13.3011 17.25 13.5V14.25H19.5C19.6989 14.25 19.8897 14.329 20.0303 14.4697C20.171 14.6103 20.25 14.8011 20.25 15ZM20.25 18V19.5C20.25 19.6989 20.171 19.8897 20.0303 20.0303C19.8897 20.171 19.6989 20.25 19.5 20.25C19.3011 20.25 19.1103 20.171 18.9697 20.0303C18.829 19.8897 18.75 19.6989 18.75 19.5V18C18.75 17.8011 18.829 17.6103 18.9697 17.4697C19.1103 17.329 19.3011 17.25 19.5 17.25C19.6989 17.25 19.8897 17.329 20.0303 17.4697C20.171 17.6103 20.25 17.8011 20.25 18Z"
      fill={color}
    />
  </svg>
);

export const ChatIcon = ({ color = '#fff', ...props }) => (
  <svg
    width="25"
    height="24"
    viewBox="0 0 25 24"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    {...props}
  >
    <path
      d="M12.78 19.231C13.484 19.181 14.1787 19.0686 14.864 18.894C15.7073 19.1467 16.5972 19.2042 17.466 19.062C17.5005 19.0575 17.5352 19.0548 17.57 19.054C17.88 19.054 18.287 19.232 18.88 19.607V18.991C18.8801 18.8836 18.9091 18.7783 18.9638 18.686C19.0185 18.5936 19.0969 18.5176 19.191 18.466C19.449 18.323 19.689 18.156 19.908 17.974C20.772 17.251 21.26 16.288 21.26 15.268C21.2597 14.9306 21.206 14.5955 21.101 14.275C21.361 13.795 21.573 13.289 21.728 12.765C22.228 13.505 22.498 14.375 22.5 15.268C22.5 16.654 21.846 17.948 20.715 18.893C20.5258 19.0504 20.3271 19.196 20.12 19.329V20.771C20.12 21.267 19.54 21.551 19.131 21.257C18.7441 20.9712 18.3436 20.7042 17.931 20.457C17.8124 20.3872 17.6891 20.3258 17.562 20.273C17.222 20.3236 16.876 20.3493 16.524 20.35C15.112 20.35 13.807 19.932 12.78 19.231ZM5.314 16.345C3.53 14.855 2.5 12.819 2.5 10.641C2.5 6.18695 6.758 2.62695 11.957 2.62695C17.156 2.62695 21.415 6.18695 21.415 10.641C21.415 15.095 17.156 18.654 11.957 18.654C11.3723 18.654 10.7963 18.6096 10.229 18.521C9.984 18.578 9.005 19.152 7.594 20.169C7.084 20.538 6.358 20.182 6.358 19.561V17.101C5.99244 16.8749 5.64355 16.6229 5.314 16.347M10.264 17.005C10.306 17.005 10.3493 17.0083 10.394 17.015C10.9106 17.1006 11.4334 17.1434 11.957 17.143C16.349 17.143 19.864 14.204 19.864 10.641C19.864 7.07795 16.349 4.13995 11.957 4.13995C7.567 4.13995 4.05 7.07895 4.05 10.641C4.05 12.364 4.871 13.986 6.323 15.2C6.68967 15.5053 7.08833 15.779 7.519 16.021C7.76 16.156 7.909 16.406 7.909 16.676V18.095C9.025 17.355 9.76 17.005 10.264 17.005Z"
      fill="white"
    />
    <path
      d="M14.864 18.894C15.7073 19.1467 16.5972 19.2042 17.466 19.062C17.5005 19.0575 17.5352 19.0548 17.57 19.054C17.88 19.054 18.287 19.232 18.88 19.607V18.991C18.8801 18.8836 18.9091 18.7783 18.9638 18.686C19.0185 18.5936 19.0969 18.5176 19.191 18.466C19.449 18.323 19.689 18.156 19.908 17.974C20.772 17.251 21.26 16.288 21.26 15.268C21.2597 14.9306 21.206 14.5955 21.101 14.275C20.5994 15.7195 19.158 16.8606 18.4999 17.2505C17.9332 17.6533 16.4126 18.546 14.864 18.894Z"
      fill="white"
    />
  </svg>
);

export const EditIcon = ({
  color = 'var(--ethora-icon-color, #000)',
  ...props
}) => (
  <svg
    width="24"
    height="24"
    viewBox="0 0 24 24"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    {...props}
  >
    <path
      d="M15 5.9997L18 8.9997M13 19.9997H21M5 15.9997L4 19.9997L8 18.9997L19.586 7.4137C19.9609 7.03864 20.1716 6.53003 20.1716 5.9997C20.1716 5.46937 19.9609 4.96075 19.586 4.5857L19.414 4.4137C19.0389 4.03876 18.5303 3.82812 18 3.82812C17.4697 3.82813 16.9611 4.03876 16.586 4.4137L5 15.9997Z"
      stroke={color}
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

export const InfoIcon = ({
  color = 'var(--ethora-icon-color, #004AC2)',
  ...props
}) => (
  <svg
    width="16"
    height="16"
    viewBox="0 0 16 16"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    {...props}
  >
    <g clip-path="url(#clip0_1256_115115)">
      <path
        d="M7.9987 14.6654C11.6806 14.6654 14.6654 11.6806 14.6654 7.9987C14.6654 4.3168 11.6806 1.33203 7.9987 1.33203C4.3168 1.33203 1.33203 4.3168 1.33203 7.9987C1.33203 11.6806 4.3168 14.6654 7.9987 14.6654Z"
        stroke={color}
        strokeWidth="1.33333"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M8 10.6654V7.9987M8 5.33203H8.00667"
        stroke={color}
        strokeWidth="1.33333"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </g>
    <defs>
      <clipPath id="clip0_1256_115115">
        <rect width="16" height="16" fill="white" />
      </clipPath>
    </defs>
  </svg>
);

export const PlusIcon = ({ color = '#fff', ...props }) => (
  <svg
    width="25"
    height="24"
    viewBox="0 0 25 24"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    {...props}
  >
    <path
      d="M19.5 12C19.5 12.5523 19.0523 13 18.5 13H13.5V18C13.5 18.5523 13.0523 19 12.5 19C11.9477 19 11.5 18.5523 11.5 18V13H6.5C5.94772 13 5.5 12.5523 5.5 12C5.5 11.4477 5.94772 11 6.5 11H11.5V6C11.5 5.44772 11.9477 5 12.5 5C13.0523 5 13.5 5.44772 13.5 6V11H18.5C19.0523 11 19.5 11.4477 19.5 12Z"
      fill={color}
    />
  </svg>
);

export const SaveIcon = ({
  color = 'var(--ethora-icon-color, #8C8C8C)',
  ...props
}) => (
  <svg
    width="18"
    height="18"
    viewBox="0 0 18 18"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    {...props}
  >
    <path
      d="M1.00207 13V14C1.00207 14.7956 0.939344 15.9374 1.50195 16.5C2.06456 17.0626 3.20643 17 4.00207 17H14.0021C14.7977 17 15.9395 17.0626 16.5021 16.5C17.0647 15.9374 17.0021 14.7956 17.0021 14V13M13.0021 9L9.00208 13M9.00208 13L5.00208 9M9.00208 13V1"
      stroke={color}
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

export const DownArrowIcon = ({
  fill = '#E7EDF9',
  color = 'var(--ethora-icon-color, #0052CD)',
  ...props
}) => (
  <svg
    width="24"
    height="24"
    viewBox="0 0 24 24"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    {...props}
  >
    <path d="M0 12C0 5.37258 5.37258 0 12 0C18.6274 0 24 5.37258 24 12C24 18.6274 18.6274 24 12 24C5.37258 24 0 18.6274 0 12Z" />
    <path
      d="M7.66602 9.79997L11.9993 14.1333L16.3327 9.79997"
      stroke={color}
      strokeLinecap="round"
    />
  </svg>
);

export const FileIcon = ({
  fill = 'var(--ethora-color-bg, #fff)',
  color = '#0052CD',
  ...props
}) => (
  <svg
    width="46"
    height="46"
    viewBox="0 0 40 40"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    {...props}
  >
    <rect width="40" height="40" rx="8" fill={fill || '#F2E6F6'} />
    <path
      d="M27 17V27C27 28.1046 26.1046 29 25 29H15C13.8954 29 13 28.1046 13 27V26V13C13 11.8954 13.8954 11 15 11H21M27 17L21 11M27 17H23C21.8954 17 21 16.1046 21 15V11"
      stroke={color || '#60269E'}
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

export const InSendingIcon = ({
  fill = '#fff',
  color = '#0052CD',
  ...props
}) => (
  <svg
    width="46"
    height="46"
    viewBox="0 0 24 24"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    {...props}
  >
    <path
      d="M12 7V12L14.5 10.5M21 12C21 16.9706 16.9706 21 12 21C7.02944 21 3 16.9706 3 12C3 7.02944 7.02944 3 12 3C16.9706 3 21 7.02944 21 12Z"
      stroke={color || '#fff'}
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

export const DoubleTick = ({ stroke = '#8C8C8C', ...props }) => (
  <svg
    width="16"
    height="16"
    viewBox="0 0 16 16"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    {...props}
  >
    <path
      d="M1.75 9.75L4.25 12.25M7.75 8.25L10.25 5.75M5.75 9.75L8.25 12.25L14.25 5.75"
      stroke={stroke}
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

export const RedCross = ({ color = '#DC2626', ...props }) => (
  <svg
    width="16"
    height="16"
    viewBox="0 0 16 16"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    {...props}
  >
    <path
      d="M4 4L12 12M12 4L4 12"
      stroke={color}
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

export const SingleTick = ({ color = '#16A34A', ...props }) => (
  <svg
    width="16"
    height="16"
    viewBox="0 0 16 16"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    {...props}
  >
    <path
      d="M4 8.5L7 11.5L12 5.5"
      stroke={color}
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

export const ChevronLeftIcon = ({
  color = 'var(--ethora-icon-color, #8C8C8C)',
  ...props
}) => (
  <svg
    width="24"
    height="24"
    viewBox="0 0 24 24"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className="ethora-mirror-rtl"
    {...props}
  >
    <path
      d="M15 5L8 12L15 19"
      stroke={color}
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

export const ChevronRightIcon = ({
  color = 'var(--ethora-icon-color, #8C8C8C)',
  ...props
}) => (
  <svg
    width="24"
    height="24"
    viewBox="0 0 24 24"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className="ethora-mirror-rtl"
    {...props}
  >
    <path
      d="M9 5L16 12L9 19"
      stroke={color}
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

export const ZoomInIcon = ({
  color = 'var(--ethora-icon-color, #8C8C8C)',
  ...props
}) => (
  <svg
    width="24"
    height="24"
    viewBox="0 0 24 24"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    {...props}
  >
    <circle cx="11" cy="11" r="6.5" stroke={color} strokeWidth="1.8" />
    <path
      d="M11 8.5V13.5M8.5 11H13.5M16 16L20.5 20.5"
      stroke={color}
      strokeWidth="1.8"
      strokeLinecap="round"
    />
  </svg>
);

export const ZoomOutIcon = ({
  color = 'var(--ethora-icon-color, #8C8C8C)',
  ...props
}) => (
  <svg
    width="24"
    height="24"
    viewBox="0 0 24 24"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    {...props}
  >
    <circle cx="11" cy="11" r="6.5" stroke={color} strokeWidth="1.8" />
    <path
      d="M8.5 11H13.5M16 16L20.5 20.5"
      stroke={color}
      strokeWidth="1.8"
      strokeLinecap="round"
    />
  </svg>
);

export const ZoomResetIcon = ({
  color = 'var(--ethora-icon-color, #8C8C8C)',
  ...props
}) => (
  <svg
    width="24"
    height="24"
    viewBox="0 0 24 24"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    {...props}
  >
    <path
      d="M4 9V5.5C4 4.67157 4.67157 4 5.5 4H9M15 4H18.5C19.3284 4 20 4.67157 20 5.5V9M20 15V18.5C20 19.3284 19.3284 20 18.5 20H15M9 20H5.5C4.67157 20 4 19.3284 4 18.5V15"
      stroke={color}
      strokeWidth="1.8"
      strokeLinecap="round"
    />
  </svg>
);

// Closed padlock - marks an end-to-end encrypted room in the chat header and
// in the room list.
export const LockIcon = ({
  color = 'var(--ethora-icon-color, #8C8C8C)',
  ...props
}) => (
  <svg
    width="24"
    height="24"
    viewBox="0 0 24 24"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    {...props}
  >
    <rect
      x="5"
      y="10.5"
      width="14"
      height="10"
      rx="2"
      stroke={color}
      strokeWidth="1.8"
    />
    <path
      d="M8 10.5V7.5C8 5.29 9.79 3.5 12 3.5C14.21 3.5 16 5.29 16 7.5V10.5"
      stroke={color}
      strokeWidth="1.8"
      strokeLinecap="round"
    />
  </svg>
);

// The same padlock struck through - a message that went out in clear in a
// room that is supposed to be encrypted. Deliberately the same shape as
// LockIcon so the difference reads as "this one is not it", and it carries
// the danger tint rather than the neutral icon colour.
export const LockOffIcon = ({
  color = 'var(--ethora-color-danger, #d92d20)',
  ...props
}) => (
  <svg
    width="24"
    height="24"
    viewBox="0 0 24 24"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    {...props}
  >
    <rect
      x="5"
      y="10.5"
      width="14"
      height="10"
      rx="2"
      stroke={color}
      strokeWidth="1.8"
    />
    <path
      d="M8 10.5V7.5C8 5.29 9.79 3.5 12 3.5C14.21 3.5 16 5.29 16 7.5V10.5"
      stroke={color}
      strokeWidth="1.8"
      strokeLinecap="round"
    />
    <path
      d="M3 3L21 21"
      stroke={color}
      strokeWidth="1.8"
      strokeLinecap="round"
    />
  </svg>
);
