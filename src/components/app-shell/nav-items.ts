import { CompassIcon, HistoryIcon, LayoutDashboardIcon, PlusIcon, SettingsIcon } from "lucide-react";

export const NAV_ITEMS = [
  { href: "/dashboard", label: "Routes", icon: LayoutDashboardIcon },
  { href: "/routes/new", label: "Plan", icon: PlusIcon, primary: true },
  { href: "/explore", label: "Explore", icon: CompassIcon },
  { href: "/rides", label: "Rides", icon: HistoryIcon },
  { href: "/settings", label: "Settings", icon: SettingsIcon },
] as const;
