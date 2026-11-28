"use client";

import { useState } from "react";
import { LogOutIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Field, FormError } from "@/components/forms/field";
import { api } from "@/lib/api/client";
import { signOut } from "@/components/pwa/service-worker-registration";
import { useFormSubmit } from "@/features/auth/use-form-submit";
import { Section } from "./section";

export function AccountSection({ email }: { email: string }) {
  const [currentPassword, setCurrent] = useState("");
  const [newPassword, setNew] = useState("");
  const { pending, error, fields, run } = useFormSubmit();

  return (
    <div className="grid gap-5">
      <Section title="Email">
        <p className="font-medium">{email}</p>
      </Section>

      <Section title="Change password" description="Other devices will be signed out.">
        <form
          className="grid gap-5"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            run(async () => {
              await api("/api/me/password", { method: "POST", body: { currentPassword, newPassword } });
              setCurrent("");
              setNew("");
              toast.success("Password changed");
            });
          }}
        >
          <FormError message={error} />
          <Field label="Current password" type="password" autoComplete="current-password" value={currentPassword} onChange={(e) => setCurrent(e.target.value)} error={fields.currentPassword} />
          <Field label="New password" type="password" autoComplete="new-password" value={newPassword} onChange={(e) => setNew(e.target.value)} error={fields.newPassword} hint="At least 10 characters." />
          <Button type="submit" disabled={pending} className="justify-self-start">
            {pending ? "Saving…" : "Change password"}
          </Button>
        </form>
      </Section>

      <Button
        variant="outline"
        size="lg"
        onClick={() => signOut()}
      >
        <LogOutIcon /> Sign out
      </Button>
    </div>
  );
}
