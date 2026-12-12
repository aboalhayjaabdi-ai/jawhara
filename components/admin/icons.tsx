import type { SVGProps } from "react";

/**
 * The admin's single icon set: 20×20 line icons with a 1.5 stroke, drawn to sit next to 13–14px UI
 * text the way Shopify's Polaris icons do. Every icon is decorative (aria-hidden) -- the control
 * that contains one carries its own accessible label.
 */
type IconProps = SVGProps<SVGSVGElement> & { size?: number };

function Svg({ size = 20, children, ...rest }: IconProps & { children: React.ReactNode }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      focusable="false"
      {...rest}
    >
      {children}
    </svg>
  );
}

export const IconHome = (p: IconProps) => (
  <Svg {...p}>
    <path d="M3.5 8.5 10 3.5l6.5 5V16a.75.75 0 0 1-.75.75H12.5V12h-5v4.75H4.25A.75.75 0 0 1 3.5 16V8.5Z" />
  </Svg>
);
export const IconOrders = (p: IconProps) => (
  <Svg {...p}>
    <path d="M3.25 11.5 5 4.75A1 1 0 0 1 5.97 4h8.06a1 1 0 0 1 .97.75l1.75 6.75V15a1 1 0 0 1-1 1H4.25a1 1 0 0 1-1-1v-3.5Z" />
    <path d="M3.5 11.5h3.75l.75 1.5h4l.75-1.5h3.75" />
  </Svg>
);
export const IconProduct = (p: IconProps) => (
  <Svg {...p}>
    <path d="M10.6 3.25H15a1.75 1.75 0 0 1 1.75 1.75v4.4a1 1 0 0 1-.3.7l-6.4 6.4a1.25 1.25 0 0 1-1.77 0l-4.33-4.33a1.25 1.25 0 0 1 0-1.77l6.4-6.4a1 1 0 0 1 .7-.3Z" />
    <circle cx="13" cy="7" r="1" fill="currentColor" stroke="none" />
  </Svg>
);
export const IconCustomer = (p: IconProps) => (
  <Svg {...p}>
    <circle cx="10" cy="7" r="3" />
    <path d="M4.25 16.25c.6-2.7 2.9-4.25 5.75-4.25s5.15 1.55 5.75 4.25" />
  </Svg>
);
export const IconDiscount = (p: IconProps) => (
  <Svg {...p}>
    <path d="M8.4 2.95a2.25 2.25 0 0 1 3.2 0l.75.75a1 1 0 0 0 .7.3h1.05a2.25 2.25 0 0 1 2.25 2.25v1.05a1 1 0 0 0 .3.7l.75.75a2.25 2.25 0 0 1 0 3.2l-.75.75a1 1 0 0 0-.3.7v1.05a2.25 2.25 0 0 1-2.25 2.25H13.05a1 1 0 0 0-.7.3l-.75.75a2.25 2.25 0 0 1-3.2 0l-.75-.75a1 1 0 0 0-.7-.3H5.9a2.25 2.25 0 0 1-2.25-2.25v-1.05a1 1 0 0 0-.3-.7l-.75-.75a2.25 2.25 0 0 1 0-3.2l.75-.75a1 1 0 0 0 .3-.7V6.25A2.25 2.25 0 0 1 5.9 4h1.05a1 1 0 0 0 .7-.3l.75-.75Z" />
    <path d="m7.75 12.25 4.5-4.5" />
    <circle cx="8" cy="8" r=".6" fill="currentColor" />
    <circle cx="12" cy="12" r=".6" fill="currentColor" />
  </Svg>
);
export const IconContent = (p: IconProps) => (
  <Svg {...p}>
    <rect x="3.25" y="3.75" width="13.5" height="12.5" rx="1.75" />
    <path d="m3.5 13.5 3.6-3.6a1 1 0 0 1 1.4 0l2.5 2.5M10.5 11.5l1.6-1.6a1 1 0 0 1 1.4 0l3 3" />
    <circle cx="12.75" cy="7.25" r="1" />
  </Svg>
);
export const IconAnalytics = (p: IconProps) => (
  <Svg {...p}>
    <path d="M4.5 16V11M8.17 16V6.5M11.83 16V9M15.5 16V4" />
  </Svg>
);
export const IconStar = (p: IconProps) => (
  <Svg {...p}>
    <path d="m10 3.25 2.03 4.3 4.6.6-3.37 3.2.86 4.65L10 13.75 5.88 16l.86-4.65-3.37-3.2 4.6-.6L10 3.25Z" />
  </Svg>
);
export const IconStore = (p: IconProps) => (
  <Svg {...p}>
    <path d="M3.25 7.5 4.5 3.75h11l1.25 3.75v.5a2.25 2.25 0 0 1-4.5 0 2.25 2.25 0 0 1-4.5 0 2.25 2.25 0 0 1-4.5 0v-.5Z" />
    <path d="M4.25 10v6.25h11.5V10M8.25 16.25v-3.5h3.5v3.5" />
  </Svg>
);
export const IconSettings = (p: IconProps) => (
  <Svg {...p}>
    {/* Gear: the dashed outer ring draws eight even teeth around the body. */}
    <circle cx="10" cy="10" r="6.4" strokeWidth={2.4} strokeDasharray="2.51 2.51" strokeLinecap="butt" />
    <circle cx="10" cy="10" r="5" />
    <circle cx="10" cy="10" r="1.9" />
  </Svg>
);
export const IconSearch = (p: IconProps) => (
  <Svg {...p}>
    <circle cx="8.75" cy="8.75" r="5" />
    <path d="m12.5 12.5 3.75 3.75" />
  </Svg>
);
export const IconChevronLeft = (p: IconProps) => (
  <Svg {...p}>
    <path d="m12 5-5 5 5 5" />
  </Svg>
);
export const IconChevronRight = (p: IconProps) => (
  <Svg {...p}>
    <path d="m8 5 5 5-5 5" />
  </Svg>
);
export const IconChevronUp = (p: IconProps) => (
  <Svg {...p}>
    <path d="m5 12.5 5-5 5 5" />
  </Svg>
);
export const IconChevronDown = (p: IconProps) => (
  <Svg {...p}>
    <path d="m5 7.5 5 5 5-5" />
  </Svg>
);
export const IconX = (p: IconProps) => (
  <Svg {...p}>
    <path d="m5.5 5.5 9 9M14.5 5.5l-9 9" />
  </Svg>
);
export const IconMenu = (p: IconProps) => (
  <Svg {...p}>
    <path d="M3.5 5.5h13M3.5 10h13M3.5 14.5h13" />
  </Svg>
);
export const IconExternal = (p: IconProps) => (
  <Svg {...p}>
    <path d="M11.5 3.75h4.75V8.5M16 4l-6.5 6.5M14.25 11.5v3.25a1.5 1.5 0 0 1-1.5 1.5h-7.5a1.5 1.5 0 0 1-1.5-1.5v-7.5a1.5 1.5 0 0 1 1.5-1.5H8.5" />
  </Svg>
);
export const IconPrint = (p: IconProps) => (
  <Svg {...p}>
    <path d="M5.75 7.5V3.75h8.5V7.5M5.75 13.5H4.5a1.25 1.25 0 0 1-1.25-1.25V8.75A1.25 1.25 0 0 1 4.5 7.5h11a1.25 1.25 0 0 1 1.25 1.25v3.5a1.25 1.25 0 0 1-1.25 1.25h-1.25" />
    <path d="M5.75 11.25h8.5v5h-8.5z" />
  </Svg>
);
export const IconPlus = (p: IconProps) => (
  <Svg {...p}>
    <path d="M10 4.5v11M4.5 10h11" />
  </Svg>
);
export const IconLogout = (p: IconProps) => (
  <Svg {...p}>
    <path d="M8 16.25H5a1.25 1.25 0 0 1-1.25-1.25V5A1.25 1.25 0 0 1 5 3.75h3M12.5 13.5 16 10l-3.5-3.5M16 10H8" />
  </Svg>
);
export const IconClock = (p: IconProps) => (
  <Svg {...p}>
    <circle cx="10" cy="10" r="6.75" />
    <path d="M10 6.25V10l2.5 1.5" />
  </Svg>
);
export const IconCollection = (p: IconProps) => (
  <Svg {...p}>
    <path d="m10 3.5 6.5 3.25L10 10 3.5 6.75 10 3.5Z" />
    <path d="m3.5 10 6.5 3.25L16.5 10M3.5 13.25 10 16.5l6.5-3.25" />
  </Svg>
);
export const IconInventory = (p: IconProps) => (
  <Svg {...p}>
    <path d="M3.75 6.5 10 3.25l6.25 3.25v7L10 16.75 3.75 13.5v-7Z" />
    <path d="M3.75 6.5 10 9.75l6.25-3.25M10 9.75v7" />
  </Svg>
);
export const IconEmail = (p: IconProps) => (
  <Svg {...p}>
    <rect x="3" y="4.75" width="14" height="10.5" rx="1.5" />
    <path d="m3.5 5.5 6.5 5 6.5-5" />
  </Svg>
);
export const IconTemplate = (p: IconProps) => (
  <Svg {...p}>
    <rect x="3.25" y="3.25" width="13.5" height="13.5" rx="1.5" />
    <path d="M3.5 7.75h13M8.25 8v8.5" />
  </Svg>
);
export const IconStaff = (p: IconProps) => (
  <Svg {...p}>
    <circle cx="7.5" cy="7.25" r="2.5" />
    <path d="M2.75 15.75c.5-2.25 2.4-3.5 4.75-3.5s4.25 1.25 4.75 3.5" />
    <path d="M12.5 4.9a2.5 2.5 0 0 1 0 4.7M14.25 12.5c1.4.4 2.55 1.5 2.95 3.25" />
  </Svg>
);
export const IconList = (p: IconProps) => (
  <Svg {...p}>
    <path d="M7.5 5.75h9M7.5 10h9M7.5 14.25h9" />
    <circle cx="4" cy="5.75" r=".75" fill="currentColor" />
    <circle cx="4" cy="10" r=".75" fill="currentColor" />
    <circle cx="4" cy="14.25" r=".75" fill="currentColor" />
  </Svg>
);
export const IconShield = (p: IconProps) => (
  <Svg {...p}>
    <path d="M10 3 4.25 5.25v4.1c0 3.45 2.45 6.4 5.75 7.65 3.3-1.25 5.75-4.2 5.75-7.65v-4.1L10 3Z" />
    <path d="m7.75 10 1.6 1.6 3-3.1" />
  </Svg>
);
export const IconTruck = (p: IconProps) => (
  <Svg {...p}>
    <path d="M2.75 5.25h9v8.5h-9zM11.75 8.25h3l2.5 2.75v2.75h-5.5" />
    <circle cx="5.75" cy="14.5" r="1.5" />
    <circle cx="14.25" cy="14.5" r="1.5" />
  </Svg>
);
export const IconDownload = (p: IconProps) => (
  <Svg {...p}>
    <path d="M10 3.75v8.5M6.5 9 10 12.5 13.5 9M4 15.75h12" />
  </Svg>
);
export const IconUpload = (p: IconProps) => (
  <Svg {...p}>
    <path d="M10 12.5V4M6.5 7.25 10 3.75l3.5 3.5M4 15.75h12" />
  </Svg>
);
export const IconRefresh = (p: IconProps) => (
  <Svg {...p}>
    <path d="M15.75 9.25A5.75 5.75 0 0 0 5.5 6.25M4.25 10.75a5.75 5.75 0 0 0 10.25 3" />
    <path d="M5.25 3.5v3h3M14.75 16.5v-3h-3" />
  </Svg>
);
export const IconAlert = (p: IconProps) => (
  <Svg {...p}>
    <circle cx="10" cy="10" r="6.75" />
    <path d="M10 6.5v4" />
    <circle cx="10" cy="13.25" r=".6" fill="currentColor" />
  </Svg>
);
export const IconCheck = (p: IconProps) => (
  <Svg {...p}>
    <path d="m5 10.5 3.25 3.25L15 7" />
  </Svg>
);
export const IconInfo = (p: IconProps) => (
  <Svg {...p}>
    <circle cx="10" cy="10" r="6.75" />
    <path d="M10 9.25v4" />
    <circle cx="10" cy="6.75" r=".6" fill="currentColor" />
  </Svg>
);
export const IconFilter = (p: IconProps) => (
  <Svg {...p}>
    <path d="M3.75 5.5h12.5M6.25 10h7.5M8.75 14.5h2.5" />
  </Svg>
);
export const IconSort = (p: IconProps) => (
  <Svg {...p}>
    <path d="M6.5 15V5M3.75 7.75 6.5 5l2.75 2.75M13.5 5v10M10.75 12.25 13.5 15l2.75-2.75" />
  </Svg>
);
export const IconCalendar = (p: IconProps) => (
  <Svg {...p}>
    <rect x="3.25" y="4.5" width="13.5" height="12" rx="1.5" />
    <path d="M3.5 8.25h13M7 3v3M13 3v3" />
  </Svg>
);
export const IconPhone = (p: IconProps) => (
  <Svg {...p}>
    <path d="M6.6 3.5H5a1.5 1.5 0 0 0-1.5 1.6c.4 6.1 5.3 11 11.4 11.4A1.5 1.5 0 0 0 16.5 15v-1.6a1 1 0 0 0-.7-.95l-2.3-.75a1 1 0 0 0-1.05.27l-.9.98a9.2 9.2 0 0 1-4.5-4.5l.98-.9a1 1 0 0 0 .27-1.05l-.75-2.3a1 1 0 0 0-.95-.7Z" />
  </Svg>
);
export const IconLocation = (p: IconProps) => (
  <Svg {...p}>
    <path d="M10 17s5.25-4.6 5.25-8.75a5.25 5.25 0 0 0-10.5 0C4.75 12.4 10 17 10 17Z" />
    <circle cx="10" cy="8.25" r="1.75" />
  </Svg>
);
export const IconImage = (p: IconProps) => (
  <Svg {...p}>
    <rect x="3.25" y="3.75" width="13.5" height="12.5" rx="1.75" />
    <path d="m3.5 13.5 3.6-3.6a1 1 0 0 1 1.4 0l5 5" />
    <circle cx="12.75" cy="7.25" r="1" />
  </Svg>
);
export const IconEdit = (p: IconProps) => (
  <Svg {...p}>
    <path d="m12.75 4.25 3 3L7.5 15.5l-3.75.75.75-3.75 8.25-8.25Z" />
  </Svg>
);
export const IconTrash = (p: IconProps) => (
  <Svg {...p}>
    <path d="M4 5.75h12M8 5.5V4.25h4V5.5M5.5 6l.75 10h7.5l.75-10" />
  </Svg>
);
export const IconDots = (p: IconProps) => (
  <Svg {...p}>
    <circle cx="5" cy="10" r="1" fill="currentColor" />
    <circle cx="10" cy="10" r="1" fill="currentColor" />
    <circle cx="15" cy="10" r="1" fill="currentColor" />
  </Svg>
);
export const IconGlobe = (p: IconProps) => (
  <Svg {...p}>
    <circle cx="10" cy="10" r="6.75" />
    <path d="M3.5 10h13M10 3.25c1.75 1.9 2.6 4.15 2.6 6.75s-.85 4.85-2.6 6.75C8.25 14.85 7.4 12.6 7.4 10s.85-4.85 2.6-6.75Z" />
  </Svg>
);
export const IconArrowRight = (p: IconProps) => (
  <Svg {...p}>
    <path d="M4.5 10h11M11 5.5l4.5 4.5-4.5 4.5" />
  </Svg>
);
export const IconReturn = (p: IconProps) => (
  <Svg {...p}>
    <path d="M7 7.25H13a3.5 3.5 0 0 1 0 7h-4" />
    <path d="M9.5 4.5 6.75 7.25 9.5 10" />
  </Svg>
);

export const IconCopy = (p: IconProps) => (
  <Svg {...p}>
    <rect x="7" y="7" width="9.5" height="9.5" rx="1.5" />
    <path d="M13 4.5V4a.5.5 0 0 0-.5-.5h-8A.5.5 0 0 0 4 4v8.5a.5.5 0 0 0 .5.5H5" />
  </Svg>
);
export const IconDrag = (p: IconProps) => (
  <Svg {...p}>
    {[6, 10, 14].map((y) => (
      <g key={y}>
        <circle cx="7.5" cy={y} r="1" fill="currentColor" stroke="none" />
        <circle cx="12.5" cy={y} r="1" fill="currentColor" stroke="none" />
      </g>
    ))}
  </Svg>
);
export const IconEye = (p: IconProps) => (
  <Svg {...p}>
    <path d="M2.75 10s2.6-5 7.25-5 7.25 5 7.25 5-2.6 5-7.25 5-7.25-5-7.25-5z" />
    <circle cx="10" cy="10" r="2.25" />
  </Svg>
);
export const IconEyeOff = (p: IconProps) => (
  <Svg {...p}>
    <path d="M8.2 5.2A7 7 0 0 1 10 5c4.65 0 7.25 5 7.25 5a12.6 12.6 0 0 1-1.9 2.5M12.1 12.2A2.25 2.25 0 0 1 7.8 9.9M5.6 6.6A12.4 12.4 0 0 0 2.75 10s2.6 5 7.25 5a6.9 6.9 0 0 0 3.4-.9" />
    <path d="M3.5 3.5l13 13" />
  </Svg>
);
