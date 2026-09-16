import type { SVGProps } from 'react';

type Icon = (props: SVGProps<SVGSVGElement>) => JSX.Element;

const stroke = {
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.3,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
};

const base = { viewBox: '0 0 16 16', width: 16, height: 16, 'aria-hidden': true } as const;

export const IconPlay: Icon = (p) => (
  <svg {...base} {...p}>
    <path d="M4.2 2.6v10.8L13.4 8z" fill="currentColor" />
  </svg>
);

export const IconPause: Icon = (p) => (
  <svg {...base} {...p}>
    <rect x="3.6" y="2.8" width="3.2" height="10.4" rx="0.6" fill="currentColor" />
    <rect x="9.2" y="2.8" width="3.2" height="10.4" rx="0.6" fill="currentColor" />
  </svg>
);

export const IconNext: Icon = (p) => (
  <svg {...base} {...p}>
    <path d="M3 3.2v9.6L10.2 8z" fill="currentColor" />
    <rect x="11.4" y="3.2" width="1.5" height="9.6" rx="0.5" fill="currentColor" />
  </svg>
);

export const IconPrev: Icon = (p) => (
  <svg {...base} {...p}>
    <path d="M13 3.2v9.6L5.8 8z" fill="currentColor" />
    <rect x="3.1" y="3.2" width="1.5" height="9.6" rx="0.5" fill="currentColor" />
  </svg>
);

export const IconShuffle: Icon = (p) => (
  <svg {...base} {...p}>
    <g {...stroke}>
      <path d="M1.8 4.2h2.4c1 0 1.7.5 2.3 1.4l2.6 4c.6.9 1.3 1.4 2.3 1.4h2.6" />
      <path d="M1.8 11.8h2.4c1 0 1.7-.5 2.3-1.4l.7-1.1" />
      <path d="M9.6 6.1l.9-1.3c.5-.4 1-.6 1.6-.6H14" />
      <path d="M12.3 2.6L14.4 4.2 12.3 5.8" />
      <path d="M12.3 8.2L14.4 11 12.3 12.6" />
    </g>
  </svg>
);

export const IconRepeat: Icon = (p) => (
  <svg {...base} {...p}>
    <g {...stroke}>
      <path d="M3 6.6V6a2.4 2.4 0 012.4-2.4h5.3" />
      <path d="M8.9 1.9l2 1.7-2 1.7" />
      <path d="M13 9.4V10a2.4 2.4 0 01-2.4 2.4H5.3" />
      <path d="M7.1 14.1l-2-1.7 2-1.7" />
    </g>
  </svg>
);

export const IconRepeatOne: Icon = (p) => (
  <svg {...base} {...p}>
    <g {...stroke}>
      <path d="M3 6.4V6a2.4 2.4 0 012.4-2.4h5.3" />
      <path d="M8.9 1.9l2 1.7-2 1.7" />
      <path d="M13 9.6V10a2.4 2.4 0 01-2.4 2.4H5.3" />
      <path d="M7.1 14.1l-2-1.7 2-1.7" />
    </g>
    <text x="8" y="10.2" textAnchor="middle" fontSize="6" fontWeight="700" fill="currentColor">
      1
    </text>
  </svg>
);

export const IconVolume: Icon = (p) => (
  <svg {...base} {...p}>
    <g {...stroke}>
      <path d="M3.6 6.2H1.4v3.6h2.2L7 12.6V3.4z" />
      <path d="M9.6 6.1a2.6 2.6 0 010 3.8" />
      <path d="M11.6 4.3a5.1 5.1 0 010 7.4" />
    </g>
  </svg>
);

export const IconVolumeMuted: Icon = (p) => (
  <svg {...base} {...p}>
    <g {...stroke}>
      <path d="M3.6 6.2H1.4v3.6h2.2L7 12.6V3.4z" />
      <path d="M10 6.4l3.4 3.4M13.4 6.4L10 9.8" />
    </g>
  </svg>
);

export const IconSearch: Icon = (p) => (
  <svg {...base} {...p}>
    <g {...stroke}>
      <circle cx="7" cy="7" r="4.6" />
      <path d="M10.4 10.4l3.2 3.2" />
    </g>
  </svg>
);

export const IconExpand: Icon = (p) => (
  <svg {...base} {...p}>
    <g {...stroke}>
      <path d="M1.8 5.4V1.8h3.6M14.2 5.4V1.8h-3.6M1.8 10.6v3.6h3.6M14.2 10.6v3.6h-3.6" />
    </g>
  </svg>
);

export const IconCollapse: Icon = (p) => (
  <svg {...base} {...p}>
    <g {...stroke}>
      <path d="M5.4 1.8v3.6H1.8M10.6 1.8v3.6h3.6M5.4 14.2v-3.6H1.8M10.6 14.2v-3.6h3.6" />
    </g>
  </svg>
);

export const IconDisc: Icon = (p) => (
  <svg {...base} {...p}>
    <g {...stroke}>
      <circle cx="8" cy="8" r="6.2" />
      <circle cx="8" cy="8" r="1.5" />
    </g>
  </svg>
);

export const IconFile: Icon = (p) => (
  <svg {...base} {...p}>
    <g {...stroke}>
      <path d="M3.4 2.2h5.2l4 4v7.6H3.4z" />
      <path d="M8.4 2.2v4.2h4.2" />
    </g>
  </svg>
);

export const IconFolder: Icon = (p) => (
  <svg {...base} {...p}>
    <g {...stroke}>
      <path d="M1.8 4.4a1 1 0 011-1h3.1l1.4 1.7h5.9a1 1 0 011 1v6.5a1 1 0 01-1 1H2.8a1 1 0 01-1-1z" />
    </g>
  </svg>
);

export const IconSidebar: Icon = (p) => (
  <svg {...base} {...p}>
    <g {...stroke}>
      <rect x="1.8" y="2.6" width="12.4" height="10.8" rx="1.4" />
      <path d="M6.4 2.6v10.8" />
    </g>
  </svg>
);

export const IconClose: Icon = (p) => (
  <svg {...base} {...p}>
    <path d="M3.4 3.4l9.2 9.2M12.6 3.4l-9.2 9.2" {...stroke} />
  </svg>
);

export const IconMinimize: Icon = (p) => (
  <svg {...base} {...p}>
    <path d="M3 8h10" {...stroke} />
  </svg>
);

export const IconMaximize: Icon = (p) => (
  <svg {...base} {...p}>
    <rect x="3.4" y="3.4" width="9.2" height="9.2" rx="1" {...stroke} />
  </svg>
);

export const IconRestore: Icon = (p) => (
  <svg {...base} {...p}>
    <g {...stroke}>
      <rect x="2.6" y="5" width="8" height="8" rx="1" />
      <path d="M5.4 5V4a1 1 0 011-1h6a1 1 0 011 1v6a1 1 0 01-1 1h-1" />
    </g>
  </svg>
);

export const IconEdit: Icon = (p) => (
  <svg {...base} {...p}>
    <g {...stroke}>
      <path d="M9.4 3.2l3.4 3.4-7 7H2.4v-3.4z" />
      <path d="M11 1.6l3.4 3.4" />
    </g>
  </svg>
);

export const IconTrash: Icon = (p) => (
  <svg {...base} {...p}>
    <g {...stroke}>
      <path d="M2.8 4.2h10.4M6.4 4.2V2.8h3.2v1.4M4.2 4.2l.7 9h6.2l.7-9" />
    </g>
  </svg>
);
