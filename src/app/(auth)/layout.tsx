import Link from "next/link";
import { Logo } from "@/components/brand/logo";

export default function AuthLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="grid min-h-dvh lg:grid-cols-[1fr_minmax(0,560px)]">
      {/* Brand panel (desktop only) */}
      <aside className="relative hidden overflow-hidden bg-card lg:block">
        <RoadArt />
        <div className="relative flex h-full flex-col justify-between p-12">
          <Link href="/" aria-label="MotoRide home">
            <Logo />
          </Link>
          <div className="max-w-md">
            <p className="font-display text-5xl leading-[0.95] font-bold uppercase">
              Pass through.
              <br />
              <span className="text-primary-ink">Stop where it matters.</span>
            </p>
            <p className="mt-4 text-lg text-muted-foreground">
              Route planning and navigation built around how riders actually ride.
            </p>
          </div>
        </div>
      </aside>

      <main className="flex flex-col px-5 pt-safe pb-safe sm:px-10">
        <div className="py-6 lg:hidden">
          <Link href="/" aria-label="MotoRide home">
            <Logo />
          </Link>
        </div>
        <div className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center py-8">{children}</div>
      </main>
    </div>
  );
}

function RoadArt() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 600 800"
      preserveAspectRatio="xMidYMid slice"
      className="absolute inset-0 h-full w-full opacity-60"
    >
      <path
        d="M-40 760 C 120 700, 80 560, 240 520 S 420 420, 330 300 S 380 120, 640 60"
        fill="none"
        className="stroke-muted"
        strokeWidth="56"
        strokeLinecap="round"
      />
      <path
        d="M-40 760 C 120 700, 80 560, 240 520 S 420 420, 330 300 S 380 120, 640 60"
        fill="none"
        className="stroke-primary"
        strokeWidth="3"
        strokeDasharray="18 16"
      />
      <circle cx="240" cy="520" r="10" className="fill-via" />
      <circle cx="330" cy="300" r="10" className="fill-via" />
      <circle cx="470" cy="150" r="16" className="fill-stop" />
    </svg>
  );
}
