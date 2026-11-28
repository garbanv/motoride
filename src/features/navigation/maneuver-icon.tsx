import { createElement } from "react";
import {
  ArrowUpIcon,
  ArrowUpLeftIcon,
  ArrowUpRightIcon,
  CornerUpLeftIcon,
  CornerUpRightIcon,
  FlagIcon,
  MergeIcon,
  RotateCwIcon,
  ShipIcon,
  Undo2Icon,
  type LucideIcon,
} from "lucide-react";

/** Valhalla maneuver type → icon. https://valhalla.github.io/valhalla/api/turn-by-turn/api-reference/ */
export function maneuverIcon(type: number): LucideIcon {
  switch (type) {
    case 4:
    case 5:
    case 6:
      return FlagIcon;
    case 9:
    case 18:
    case 20:
    case 23:
      return ArrowUpRightIcon;
    case 10:
    case 11:
      return CornerUpRightIcon;
    case 12:
    case 13:
      return Undo2Icon;
    case 14:
    case 15:
      return CornerUpLeftIcon;
    case 16:
    case 19:
    case 21:
    case 24:
      return ArrowUpLeftIcon;
    case 25:
    case 37:
    case 38:
      return MergeIcon;
    case 26:
    case 27:
      return RotateCwIcon;
    case 28:
    case 29:
      return ShipIcon;
    default:
      return ArrowUpIcon;
  }
}


/** Stable component wrapper (picking a component during render upsets the React Compiler). */
export function ManeuverIcon({ type, className, strokeWidth }: { type: number | null; className?: string; strokeWidth?: number }) {
  return createElement(type == null ? ArrowUpIcon : maneuverIcon(type), { className, strokeWidth, "aria-hidden": true });
}
