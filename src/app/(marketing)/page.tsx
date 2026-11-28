import Link from "next/link";
import { REGISTRATION_OPEN } from "@/lib/registration";
import { Suspense } from "react";
import { BatteryChargingIcon, CloudOffIcon, RouteIcon, Share2Icon } from "lucide-react";
import { Logo } from "@/components/brand/logo";
import { Button } from "@/components/ui/button";
import { WaypointGlyph } from "@/components/routes/waypoint-badge";
import { getCurrentUser } from "@/server/auth/current-user";

export default function LandingPage() {
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="mx-auto flex w-full max-w-6xl items-center justify-between px-5 pt-safe sm:px-8">
        <div className="py-5">
          <Logo />
        </div>
        <Suspense fallback={<HeaderActions signedIn={false} />}>
          <SessionAwareActions />
        </Suspense>
      </header>

      <main className="flex-1">
        <section className="mx-auto grid w-full max-w-6xl items-center gap-12 px-5 pt-10 pb-16 sm:px-8 lg:grid-cols-[1.1fr_1fr] lg:pt-20">
          <div>
            <p className="text-sm font-semibold tracking-[0.2em] text-primary-ink uppercase">Motorcycle touring, planned right</p>
            <h1 className="mt-4 text-6xl leading-[0.9] font-bold uppercase sm:text-7xl lg:text-8xl">
              Ride through.
              <br />
              <span className="text-primary-ink">Never back.</span>
            </h1>
            <p className="mt-6 max-w-lg text-lg text-muted-foreground sm:text-xl">
              Mark the passes and villages you want to ride <em>through</em> and the places you actually want to <em>stop</em>.
              MotoRide ticks off via points as you pass them — no U-turns, no recalculating back to a corner you already took.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              {REGISTRATION_OPEN && (
                <Button asChild size="xl">
                  <Link href="/register">Start planning — free</Link>
                </Button>
              )}
              <Button asChild size="xl" variant="outline">
                <Link href="/login">Sign in</Link>
              </Button>
            </div>
          </div>
          <RouteStrip />
        </section>

        <section className="border-t bg-card/50">
          <div className="mx-auto grid w-full max-w-6xl gap-px px-5 py-14 sm:grid-cols-2 sm:px-8 lg:grid-cols-4">
            <Feature icon={RouteIcon} title="Via vs. stop">
              Two kinds of waypoints with two kinds of behaviour. Vias complete themselves; stops wait for you.
            </Feature>
            <Feature icon={CloudOffIcon} title="Made for dead zones">
              Routes and progress live on your phone. Lose signal in a valley and keep riding.
            </Feature>
            <Feature icon={BatteryChargingIcon} title="Handlebar-first">
              Huge controls, high contrast, sunlight mode, voice prompts and screen wake lock.
            </Feature>
            <Feature icon={Share2Icon} title="Share the good roads">
              Publish routes, send a link, or copy a friend&apos;s ride into your own collection.
            </Feature>
          </div>
        </section>
      </main>

      <footer className="mx-auto w-full max-w-6xl px-5 py-8 text-sm text-muted-foreground sm:px-8">
        Map data © OpenStreetMap contributors.
      </footer>
    </div>
  );
}

async function SessionAwareActions() {
  const user = await getCurrentUser();
  return <HeaderActions signedIn={!!user} />;
}

function HeaderActions({ signedIn }: { signedIn: boolean }) {
  return signedIn ? (
    <Button asChild>
      <Link href="/dashboard">Open dashboard</Link>
    </Button>
  ) : (
    <div className="flex items-center gap-2">
      <Button asChild variant="ghost">
        <Link href="/login">Sign in</Link>
      </Button>
      {REGISTRATION_OPEN && (
        <Button asChild className="hidden sm:inline-flex">
          <Link href="/register">Create account</Link>
        </Button>
      )}
    </div>
  );
}

function Feature({ icon: Icon, title, children }: { icon: typeof RouteIcon; title: string; children: React.ReactNode }) {
  return (
    <div className="p-5">
      <Icon className="size-7 text-primary-ink" />
      <h2 className="mt-3 text-2xl font-bold uppercase">{title}</h2>
      <p className="mt-1 text-muted-foreground">{children}</p>
    </div>
  );
}

/** A miniature of the navigation timeline: the core idea in one picture. */
function RouteStrip() {
  const items = [
    { type: "START", name: "Bormio", meta: "08:30", state: "done" },
    { type: "VIA", name: "Passo dello Stelvio", meta: "passed ✓", state: "done" },
    { type: "VIA", name: "Prad am Stilfserjoch", meta: "passed ✓", state: "done" },
    { type: "STOP", name: "Lunch in Glurns", meta: "in 6.2 km · 60 min stop", state: "next" },
    { type: "VIA", name: "Reschenpass", meta: "28 km", state: "todo" },
    { type: "DESTINATION", name: "Landeck", meta: "ETA 16:40", state: "todo" },
  ] as const;
  return (
    <div className="rounded-3xl border bg-card p-5 shadow-2xl shadow-black/20 sm:p-7" aria-label="Example route progress">
      <div className="mb-5 flex items-baseline justify-between">
        <span className="font-display text-sm font-semibold tracking-widest text-muted-foreground uppercase">Now riding</span>
        <span className="font-display text-3xl font-bold">
          83<span className="text-lg text-muted-foreground"> km</span>
        </span>
      </div>
      <ol>
        {items.map((it, i) => (
          <li key={i} className="relative flex items-center gap-4 pb-5 last:pb-0">
            {i < items.length - 1 && (
              <span
                aria-hidden="true"
                className={`absolute top-6 left-[11px] h-[calc(100%-12px)] w-0.5 ${it.state === "done" ? "bg-primary" : "bg-border"}`}
              />
            )}
            <span className="relative z-10 flex size-6 items-center justify-center rounded-full bg-card">
              <WaypointGlyph type={it.type} className={it.type === "STOP" ? "size-6" : "size-5"} />
            </span>
            <div className="flex min-w-0 flex-1 items-baseline justify-between gap-3">
              <span className={`truncate font-medium ${it.state === "next" ? "text-stop" : ""} ${it.state === "done" ? "text-muted-foreground" : ""} ${it.state === "done" && it.type === "VIA" ? "line-through" : ""}`}>
                {it.name}
              </span>
              <span className="shrink-0 text-sm text-muted-foreground">{it.meta}</span>
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}
