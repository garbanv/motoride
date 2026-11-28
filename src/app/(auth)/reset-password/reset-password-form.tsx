"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Field, FormError } from "@/components/forms/field";
import { api } from "@/lib/api/client";
import { useFormSubmit } from "@/features/auth/use-form-submit";

export function ResetPasswordForm() {
  const router = useRouter();
  const token = useSearchParams().get("token") ?? "";
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const { pending, error, fields, run, setFields } = useFormSubmit();

  if (!token) {
    return (
      <div className="grid gap-5">
        <FormError message="This reset link is missing its token. Request a new one." />
        <Button asChild size="lg">
          <Link href="/forgot-password">Request a new link</Link>
        </Button>
      </div>
    );
  }

  return (
    <form
      className="grid gap-5"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        if (password !== confirm) {
          setFields({ confirm: "Passwords don't match" });
          return;
        }
        run(async () => {
          await api("/api/auth/reset-password", { method: "POST", body: { token, password } });
          router.replace("/dashboard");
          router.refresh();
        });
      }}
    >
      <FormError message={error} />
      <Field label="New password" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} error={fields.password} hint="At least 10 characters." />
      <Field label="Confirm password" type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} error={fields.confirm} />
      <Button type="submit" size="lg" disabled={pending} className="w-full">
        {pending ? "Saving…" : "Set password and sign in"}
      </Button>
      {error && (
        <Link href="/forgot-password" className="text-center text-sm text-muted-foreground underline-offset-4 hover:underline">
          Request a new link
        </Link>
      )}
    </form>
  );
}
