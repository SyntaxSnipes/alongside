import type { ReactNode } from 'react';

// Inline outline icons (1.75 px stroke, 24 × 24 grid): no icon font or CDN, so they work offline.
// Always decorative: the text next to an icon carries the meaning.

function Svg({ children, size = 20 }: { children: ReactNode; size?: number }) {
  return (
    <svg
      className="icon"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {children}
    </svg>
  );
}

export type IconProps = { size?: number };
type P = IconProps;

/** Two wings either side of a body: the Alongside logo mark. */
export const LogoMark = ({ size }: P) => (
  <Svg size={size}>
    <path d="M12 7v12" />
    <path d="M12 9C10 5 4.5 3.5 3.5 6S5 12 9.5 12C5.5 13 5 17 7.5 18s4-2 4.5-5" />
    <path d="M12 9c2-4 7.5-5.5 8.5-3S19 12 14.5 12c4 1 4.5 5 2 6s-4-2-4.5-5" />
  </Svg>
);
export const Home = ({ size }: P) => (
  <Svg size={size}>
    <path d="M4 11l8-6 8 6" />
    <path d="M6 10v9h12v-9" />
  </Svg>
);
export const Chart = ({ size }: P) => (
  <Svg size={size}>
    <path d="M4 20h16" />
    <path d="M7 16v-5M12 16V6M17 16v-8" />
  </Svg>
);
export const Route = ({ size }: P) => (
  <Svg size={size}>
    <circle cx="6" cy="18" r="2" />
    <circle cx="18" cy="6" r="2" />
    <path d="M8 18h6a3 3 0 0 0 0-6h-4a3 3 0 0 1 0-6h6" />
  </Svg>
);
export const Clipboard = ({ size }: P) => (
  <Svg size={size}>
    <rect x="6" y="5" width="12" height="16" rx="2" />
    <path d="M9 5V3.5h6V5" />
    <path d="M9 11h6M9 15h4" />
  </Svg>
);
export const Chevron = ({ size = 14 }: P) => (
  <Svg size={size}>
    <path d="M9 6l6 6-6 6" />
  </Svg>
);
export const Printer = ({ size }: P) => (
  <Svg size={size}>
    <path d="M7 9V4h10v5" />
    <rect x="4" y="9" width="16" height="7" rx="2" />
    <path d="M7 14h10v6H7z" />
  </Svg>
);
export const Download = ({ size }: P) => (
  <Svg size={size}>
    <path d="M12 4v11" />
    <path d="M7 10l5 5 5-5" />
    <path d="M5 20h14" />
  </Svg>
);
export const Shield = ({ size }: P) => (
  <Svg size={size}>
    <path d="M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6z" />
    <path d="M9 12l2 2 4-4" />
  </Svg>
);
export const Alert = ({ size }: P) => (
  <Svg size={size}>
    <path d="M12 4l9 16H3z" />
    <path d="M12 10v4M12 17v.01" />
  </Svg>
);
export const Check = ({ size }: P) => (
  <Svg size={size}>
    <path d="M5 12l4.5 4.5L19 7" />
  </Svg>
);
export const Steps = ({ size }: P) => (
  <Svg size={size}>
    <path d="M4 19h5v-5h5V9h6" />
  </Svg>
);
export const Crossing = ({ size }: P) => (
  <Svg size={size}>
    <path d="M4 5v14M20 5v14" />
    <path d="M8 8h8M8 12h8M8 16h8" />
  </Svg>
);
export const Pin = ({ size }: P) => (
  <Svg size={size}>
    <path d="M12 21s-6-5.5-6-11a6 6 0 0 1 12 0c0 5.5-6 11-6 11z" />
    <circle cx="12" cy="10" r="2" />
  </Svg>
);
export const Coins = ({ size }: P) => (
  <Svg size={size}>
    <ellipse cx="12" cy="7" rx="6" ry="2.5" />
    <path d="M6 7v5c0 1.4 2.7 2.5 6 2.5s6-1.1 6-2.5V7" />
    <path d="M6 12v5c0 1.4 2.7 2.5 6 2.5s6-1.1 6-2.5v-5" />
  </Svg>
);
export const Wheelchair = ({ size }: P) => (
  <Svg size={size}>
    <circle cx="11" cy="4.5" r="1.5" />
    <path d="M11 7v6h5l2 5" />
    <path d="M8 10.5a5 5 0 1 0 6.5 7" />
  </Svg>
);
export const Eye = ({ size }: P) => (
  <Svg size={size}>
    <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" />
    <circle cx="12" cy="12" r="2.5" />
  </Svg>
);
export const Info = ({ size }: P) => (
  <Svg size={size}>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 11v5M12 8v.01" />
  </Svg>
);

// Direction arrows for the turn banner (the instruction text says the same in words).
export const ArrowUp = ({ size }: P) => (
  <Svg size={size}>
    <path d="M12 20V5" />
    <path d="M6 11l6-6 6 6" />
  </Svg>
);
export const TurnLeft = ({ size }: P) => (
  <Svg size={size}>
    <path d="M17 20v-7a4 4 0 0 0-4-4H5" />
    <path d="M9 5L5 9l4 4" />
  </Svg>
);
export const TurnRight = ({ size }: P) => (
  <Svg size={size}>
    <path d="M7 20v-7a4 4 0 0 1 4-4h8" />
    <path d="M15 5l4 4-4 4" />
  </Svg>
);
export const TurnBack = ({ size }: P) => (
  <Svg size={size}>
    <path d="M9 20V9a4 4 0 0 1 8 0v3" />
    <path d="M13 9l4 4 4-4" />
  </Svg>
);
export const Flag = ({ size }: P) => (
  <Svg size={size}>
    <path d="M5 21V4" />
    <path d="M5 4h11l-2 4 2 4H5" />
  </Svg>
);
export const Play = ({ size }: P) => (
  <Svg size={size}>
    <path d="M8 5l11 7-11 7z" />
  </Svg>
);
export const Camera = ({ size }: P) => (
  <Svg size={size}>
    <path d="M4 8h3l2-3h6l2 3h3v11H4z" />
    <circle cx="12" cy="13" r="3.5" />
  </Svg>
);
export const Device = ({ size }: P) => (
  <Svg size={size}>
    <rect x="7" y="3" width="10" height="18" rx="2" />
    <path d="M11 18h2" />
  </Svg>
);
export const Menu = ({ size }: P) => (
  <Svg size={size}>
    <path d="M4 7h16M4 12h16M4 17h16" />
  </Svg>
);
/** A speech bubble with a mark: "Report", as in the design's tab bar. */
export const Report = ({ size }: P) => (
  <Svg size={size}>
    <path d="M5 4h14a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H10l-5 4V5a1 1 0 0 1 1-1z" />
    <path d="M12 7.5v3.5M12 13.5v.01" />
  </Svg>
);
export const Wifi = ({ size }: P) => (
  <Svg size={size}>
    <path d="M3 9a13 13 0 0 1 18 0M6.5 12.5a8 8 0 0 1 11 0M10 16a3 3 0 0 1 4 0" />
    <path d="M12 19.5v.01" />
  </Svg>
);
export const Speaker = ({ size }: P) => (
  <Svg size={size}>
    <path d="M4 10h3l5-4v12l-5-4H4z" />
    <path d="M16 9.5a3.5 3.5 0 0 1 0 5M18.5 7a7 7 0 0 1 0 10" />
  </Svg>
);
export const Close = ({ size }: P) => (
  <Svg size={size}>
    <path d="M6 6l12 12M18 6L6 18" />
  </Svg>
);
export const Search = ({ size }: P) => (
  <Svg size={size}>
    <circle cx="11" cy="11" r="6.5" />
    <path d="M16 16l4 4" />
  </Svg>
);
export const Back = ({ size = 18 }: P) => (
  <Svg size={size}>
    <path d="M15 6l-6 6 6 6" />
  </Svg>
);
export const Building = ({ size }: P) => (
  <Svg size={size}>
    <path d="M4 20h16M6 20V9l6-4 6 4v11" />
    <path d="M10 20v-5h4v5" />
  </Svg>
);
export const Book = ({ size }: P) => (
  <Svg size={size}>
    <path d="M12 7c-2-1.5-5-2-8-1.5v12c3-.5 6 0 8 1.5 2-1.5 5-2 8-1.5v-12c-3-.5-6 0-8 1.5z" />
    <path d="M12 7v12" />
  </Svg>
);
export const Bus = ({ size }: P) => (
  <Svg size={size}>
    <rect x="5" y="4" width="14" height="13" rx="2" />
    <path d="M5 11h14M8 17v2M16 17v2" />
  </Svg>
);
export const Gate = ({ size }: P) => (
  <Svg size={size}>
    <path d="M4 20V6M20 20V6M4 9h16" />
    <path d="M9 9v11M15 9v11" />
  </Svg>
);
export const Parking = ({ size }: P) => (
  <Svg size={size}>
    <path d="M9 19V5h4.5a3.5 3.5 0 0 1 0 7H9" />
  </Svg>
);
export const Expand = ({ size }: P) => (
  <Svg size={size}>
    <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />
  </Svg>
);
export const Shrink = ({ size }: P) => (
  <Svg size={size}>
    <path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" />
  </Svg>
);
