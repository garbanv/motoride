"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";
import { NAV_ITEMS } from "./nav-items";

function isActive(pathname: string | null, href: string) {
  if (!pathname) return false;
  return pathname === href || (href !== "/routes/new" && pathname.startsWith(href + "/"));
}

/*
 * Each nav has a pure variant (pathname passed in, null = nothing highlighted) used as the
 * <Suspense> fallback, and a live variant reading usePathname(). With Cache Components,
 * usePathname() on dynamic routes must sit inside a Suspense boundary.
 */

export function SideNav() {
  return <SideNavView pathname={usePathname()} />;
}

export function BottomNav() {
  return <BottomNavView pathname={usePathname()} />;
}

/** Desktop: vertical rail. */
export function SideNavView({ pathname }: { pathname: string | null }) {
  return (
    <nav aria-label="Main" className="grid gap-1">
      {NAV_ITEMS.map((item) => {
        const active = isActive(pathname, item.href);
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "flex h-11 items-center gap-3 rounded-lg px-3 font-medium transition-colors",
              "primary" in item && item.primary
                ? "mb-2 bg-primary text-primary-foreground hover:bg-primary/85"
                : active
                  ? "bg-sidebar-accent text-foreground"
                  : "text-muted-foreground hover:bg-sidebar-accent hover:text-foreground",
            )}
          >
            <item.icon className="size-5" />
            {"primary" in item && item.primary ? "Plan a route" : item.label}
          </Link>
        );
      })}
    </nav>
  );
}

/** Mobile: bottom tab bar with a raised primary action. */
export function BottomNavView({ pathname }: { pathname: string | null }) {
  return (
    <nav
      aria-label="Main"
      className="fixed inset-x-0 bottom-0 z-40 border-t bg-background/95 pb-safe backdrop-blur supports-[backdrop-filter]:bg-background/80 md:hidden"
    >
      <ul className="mx-auto grid h-16 max-w-md grid-cols-5">
        {NAV_ITEMS.map((item) => {
          const active = isActive(pathname, item.href);
          const primary = "primary" in item && item.primary;
          return (
            <li key={item.href} className="flex">
              <Link
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex flex-1 flex-col items-center justify-center gap-0.5 text-xs font-medium",
                  active ? "text-primary-ink" : "text-muted-foreground",
                )}
              >
                <span
                  className={cn(
                    "flex items-center justify-center",
                    primary && "size-9 rounded-full bg-primary text-primary-foreground",
                  )}
                >
                  <item.icon className="size-5" />
                </span>
                {item.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
