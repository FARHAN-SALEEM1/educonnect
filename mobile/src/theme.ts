/**
 * The same palette the web app uses, so a parent who has seen one recognises
 * the other. Taken from `frontend/src/App.jsx` — if that changes, change this.
 */
export const T = {
  forest: "#1B4332",
  green: "#2D6A4F",
  mint: "#52B788",
  lightMint: "#D8F3DC",
  gold: "#C9A84C",
  clay: "#C1440E",
  ink: "#0F172A",
  muted: "#64748B",
  border: "#E2E8F0",
  bg: "#F8FAFC",
  card: "#FFFFFF",
  paper: "#F1F5F9",
  success: "#059669",
  warning: "#D97706",
  danger: "#DC2626",
  blue: "#2563EB",
} as const;

/** Attendance statuses carry the same colour wherever they appear. */
export const statusColour = (status: string) => {
  const s = String(status).toUpperCase();
  if (s === "PRESENT") return T.success;
  if (s === "ABSENT") return T.danger;
  if (s === "LATE") return T.warning;
  return T.blue; // LEAVE
};

/** Rupees as a school writes them: "Rs. 12,500", never "PKR 12500.00". */
export const rupees = (n: number | null | undefined) =>
  `Rs. ${Math.round(Number(n) || 0).toLocaleString("en-PK")}`;
