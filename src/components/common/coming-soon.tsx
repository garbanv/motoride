import Link from "next/link";
import type { LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";

/** Honest placeholder for screens scheduled in a later phase. */
export function ComingSoon({
  icon: Icon,
  eyebrow,
  title,
  children,
}: {
  icon: LucideIcon;
  eyebrow: string;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div className="mx-auto flex w-full max-w-xl flex-col items-start px-4 py-12 sm:px-6 md:py-20">
      <span className="flex size-14 items-center justify-center rounded-2xl bg-accent text-primary-ink">
        <Icon className="size-7" />
      </span>
      <p className="mt-6 text-sm font-medium tracking-wider text-primary-ink uppercase">{eyebrow}</p>
      <h1 className="mt-1 text-4xl font-bold uppercase">{title}</h1>
      <div className="mt-3 text-lg text-muted-foreground">{children}</div>
      <Button asChild variant="outline" size="lg" className="mt-8">
        <Link href="/dashboard">Back to your routes</Link>
      </Button>
    </div>
  );
}
