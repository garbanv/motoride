"use client";

import { useEffect, useState } from "react";
import { DownloadIcon, ShareIcon, XIcon } from "lucide-react";
import { Button } from "@/components/ui/button";

type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

const DISMISS_KEY = "mr-install-dismissed";

function readDismissed() {
  try {
    return localStorage.getItem(DISMISS_KEY) === "1";
  } catch {
    return false;
  }
}

/**
 * Install card. Chromium: uses the deferred `beforeinstallprompt`.
 * iOS Safari has no install API, so we show the Share → Add to Home Screen hint instead.
 */
export function InstallPrompt() {
  const [deferred, setDeferred] = useState<BeforeInstallPromptEvent | null>(null);
  const [mode, setMode] = useState<"hidden" | "native" | "ios">("hidden");

  useEffect(() => {
    const standalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      (navigator as Navigator & { standalone?: boolean }).standalone === true;
    if (standalone || readDismissed()) return;

    const ua = navigator.userAgent;
    const isIos = /iPad|iPhone|iPod/.test(ua) || (ua.includes("Macintosh") && navigator.maxTouchPoints > 1);
    const isSafari = /Safari/.test(ua) && !/CriOS|FxiOS|EdgiOS/.test(ua);
    // Deferred to avoid a synchronous setState inside the effect body.
    if (isIos && isSafari) queueMicrotask(() => setMode("ios"));

    const onPrompt = (e: Event) => {
      e.preventDefault();
      setDeferred(e as BeforeInstallPromptEvent);
      setMode("native");
    };
    const onInstalled = () => setMode("hidden");
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  if (mode === "hidden") return null;

  const dismiss = () => {
    try {
      localStorage.setItem(DISMISS_KEY, "1");
    } catch {}
    setMode("hidden");
  };

  return (
    <div role="region" aria-label="Install app" className="relative flex items-center gap-4 rounded-2xl border border-primary/40 bg-accent p-4 shadow-xl">
      <div className="min-w-0 flex-1">
        <p className="font-display text-lg font-bold uppercase">Put MotoRide on your home screen</p>
        <p className="text-sm text-muted-foreground">
          {mode === "ios" ? (
            <>
              Tap <ShareIcon className="inline size-4 align-text-bottom" aria-label="Share" /> then{" "}
              <strong>Add to Home Screen</strong> for full-screen navigation.
            </>
          ) : (
            "Full-screen on your handlebar mount, and it keeps working when signal drops."
          )}
        </p>
      </div>
      {mode === "native" && deferred && (
        <Button
          onClick={async () => {
            await deferred.prompt();
            const { outcome } = await deferred.userChoice;
            setDeferred(null);
            if (outcome === "accepted") setMode("hidden");
          }}
        >
          <DownloadIcon /> Install
        </Button>
      )}
      <Button variant="ghost" size="icon" aria-label="Dismiss" onClick={dismiss} className="shrink-0">
        <XIcon />
      </Button>
    </div>
  );
}
