import type { CSSProperties } from "react";

type P = { style?: CSSProperties };
const S = (sw = 2) => ({ viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: sw });

export const IconBook = (p: P) => <svg {...S(1.8)} {...p}><path d="M12 6c-2-1.5-5-2-8-1.5V19c3-.5 6 0 8 1.5 2-1.5 5-2 8-1.5V4.5C17 4 14 4.5 12 6zm0 0v14.5" /></svg>;
export const IconMark = (p: P & { on?: boolean }) => <svg {...S(1.8)} fill={p.on ? "currentColor" : "none"} style={p.style}><path d="M6 3h12v18l-6-4-6 4z" /></svg>;
export const IconArrow = () => <svg {...S()}><path d="M5 12h14m-6-6 6 6-6 6" /></svg>;
export const IconChevron = () => <svg {...S()}><path d="m6 9 6 6 6-6" /></svg>;
export const IconSearch = () => <svg {...S()}><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>;

const T = (p: P, children: React.ReactNode) => <svg {...S(1.6)} {...p}>{children}</svg>;
export const TOPICS: [string, (p: P) => React.ReactElement][] = [
  ["Leadership", (p) => T(p, <><circle cx="12" cy="7" r="3" /><circle cx="5" cy="9" r="2.3" /><circle cx="19" cy="9" r="2.3" /><path d="M6.5 20v-2a5.5 5.5 0 0 1 11 0v2M1.5 19v-1a3.5 3.5 0 0 1 4.5-3.4M22.5 19v-1a3.5 3.5 0 0 0-4.5-3.4" /></>)],
  ["Finance", (p) => T(p, <><ellipse cx="12" cy="6" rx="7" ry="2.8" /><path d="M5 6v4c0 1.5 3.1 2.8 7 2.8s7-1.3 7-2.8V6M5 10v4c0 1.5 3.1 2.8 7 2.8s7-1.3 7-2.8v-4M5 14v4c0 1.5 3.1 2.8 7 2.8s7-1.3 7-2.8v-4" /></>)],
  ["Technology", (p) => T(p, <><rect x="4" y="5" width="16" height="11" rx="1.5" /><path d="M2 19h20" /></>)],
  ["Marketing", (p) => T(p, <path d="M3 10v4h3l7 5V5L6 10H3zM17 9a4 4 0 0 1 0 6M19.5 6.5a8 8 0 0 1 0 11" />)],
  ["Growth", (p) => T(p, <path d="M4 20v-5h3v5zM10.5 20v-9h3v9zM17 20V5h3v15zM2 20h20" />)],
];
