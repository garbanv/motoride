import Link from "next/link";
import { LinkIcon } from "lucide-react";
import { Button } from "@/components/ui/button";

export default function SharedNotFound() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col items-start justify-center px-6">
      <LinkIcon className="size-10 text-primary-ink" />
      <h1 className="mt-5 text-4xl font-bold uppercase">Link not available</h1>
      <p className="mt-2 text-muted-foreground">This share link is invalid, has expired, or the owner turned it off.</p>
      <Button asChild size="lg" className="mt-6">
        <Link href="/">Go to MotoRide</Link>
      </Button>
    </main>
  );
}
