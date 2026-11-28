import type { Metadata } from "next";
import { Suspense } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { requireUser } from "@/server/auth/current-user";
import { getPreferences } from "@/server/repositories/users";
import { SettingsTabs } from "@/features/settings/settings-tabs";

export const metadata: Metadata = { title: "Settings" };

export default function SettingsPage() {
  return (
    <div className="mx-auto w-full max-w-2xl px-4 py-6 sm:px-6 md:py-10">
      <h1 className="mb-6 text-4xl font-bold uppercase">Settings</h1>
      <Suspense fallback={<Skeleton className="h-[480px]" />}>
        <SettingsContent />
      </Suspense>
    </div>
  );
}

async function SettingsContent() {
  const user = await requireUser("/settings");
  const preferences = await getPreferences(user.id);
  return <SettingsTabs user={user} preferences={preferences} />;
}
