import Link from "next/link";
import { Suspense } from "react";
import { Logo, LogoMark } from "@/components/brand/logo";
import { BottomNav, BottomNavView, SideNav, SideNavView } from "@/components/app-shell/app-nav";
import { UserMenu } from "@/components/app-shell/user-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { getCurrentUser } from "@/server/auth/current-user";

export default function AppLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="min-h-dvh md:grid md:grid-cols-[256px_minmax(0,1fr)]">
      <aside className="sticky top-0 hidden h-dvh flex-col gap-8 border-r bg-sidebar p-4 md:flex">
        <Link href="/dashboard" className="px-2 pt-2" aria-label="MotoRide dashboard">
          <Logo />
        </Link>
        <Suspense fallback={<SideNavView pathname={null} />}>
          <SideNav />
        </Suspense>
        <div className="mt-auto">
          <Suspense fallback={<Skeleton className="h-12 w-full" />}>
            <CurrentUserMenu />
          </Suspense>
        </div>
      </aside>

      <div className="flex min-w-0 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b bg-background/90 px-4 pt-safe backdrop-blur md:hidden">
          <Link href="/dashboard" aria-label="MotoRide dashboard" className="flex items-center gap-2">
            <LogoMark className="size-7" />
            <span className="font-display text-lg font-bold uppercase">
              Moto<span className="text-primary-ink">Ride</span>
            </span>
          </Link>
          <Suspense fallback={<Skeleton className="size-9 rounded-full" />}>
            <CurrentUserMenu compact />
          </Suspense>
        </header>
        <main className="flex-1 pb-24 md:pb-10">{children}</main>
      </div>

      <Suspense fallback={<BottomNavView pathname={null} />}>
        <BottomNav />
      </Suspense>
    </div>
  );
}

async function CurrentUserMenu({ compact }: { compact?: boolean }) {
  const user = await getCurrentUser();
  if (!user) return null;
  return (
    <UserMenu
      compact={compact}
      user={{ displayName: user.displayName, username: user.username, avatarUrl: user.avatarUrl }}
    />
  );
}
