"use client";

import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { Preferences } from "@/lib/validation/profile";
import type { CurrentUser } from "@/server/auth/current-user";
import { AccountSection } from "./account-section";
import { PreferencesForm } from "./preferences-form";
import { ProfileForm } from "./profile-form";

export function SettingsTabs({ user, preferences }: { user: CurrentUser; preferences: Preferences }) {
  return (
    <Tabs defaultValue="profile">
      <TabsList className="mb-6 w-full">
        <TabsTrigger value="profile">Profile</TabsTrigger>
        <TabsTrigger value="riding">Riding</TabsTrigger>
        <TabsTrigger value="account">Account</TabsTrigger>
      </TabsList>
      <TabsContent value="profile">
        <ProfileForm user={user} />
      </TabsContent>
      <TabsContent value="riding">
        <PreferencesForm initial={preferences} />
      </TabsContent>
      <TabsContent value="account">
        <AccountSection email={user.email} />
      </TabsContent>
    </Tabs>
  );
}
