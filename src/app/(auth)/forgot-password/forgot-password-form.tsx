"use client";

import Link from "next/link";
import { useState } from "react";
import { MailCheckIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, FormError } from "@/components/forms/field";
import { api } from "@/lib/api/client";
import { useFormSubmit } from "@/features/auth/use-form-submit";

export function ForgotPasswordForm() {
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const { pending, error, fields, run } = useFormSubmit();

  if (sent) {
    return (
      <div className="grid gap-5">
        <div className="flex gap-3 rounded-xl border bg-card p-4">
          <MailCheckIcon className="mt-0.5 size-5 shrink-0 text-primary-ink" />
          <p className="text-sm">
            If an account exists for <strong>{email}</strong>, a reset link is on its way. It expires in 30 minutes.
          </p>
        </div>
        <Button asChild variant="outline" size="lg">
          <Link href="/login">Back to sign in</Link>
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
        run(async () => {
          await api("/api/auth/forgot-password", { method: "POST", body: { email } });
          setSent(true);
        });
      }}
    >
      <FormError message={error} />
      <Field label="Email" name="email" type="email" autoComplete="email" inputMode="email" value={email} onChange={(e) => setEmail(e.target.value)} error={fields.email} />
      <Button type="submit" size="lg" disabled={pending} className="w-full">
        {pending ? "Sending…" : "Send reset link"}
      </Button>
      <Link href="/login" className="text-center text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">
        Back to sign in
      </Link>
    </form>
  );
}
