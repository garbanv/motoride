"use client";

import { Button } from "@/components/ui/button";

export function RetryButton() {
  return (
    <Button size="xl" onClick={() => location.reload()}>
      Try again
    </Button>
  );
}
