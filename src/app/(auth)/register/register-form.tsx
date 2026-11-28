"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Field, FormError } from "@/components/forms/field";
import { api } from "@/lib/api/client";
import { registerSchema } from "@/lib/validation/auth";
import { safeNext, useFormSubmit } from "@/features/auth/use-form-submit";

export function RegisterForm() {
  const router = useRouter();
  const next = safeNext(useSearchParams().get("next"));
  const [form, setForm] = useState({ displayName: "", username: "", email: "", password: "" });
  const { pending, error, fields, run, setFields } = useFormSubmit();
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  return (
    <form
      className="grid gap-5"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        const parsed = registerSchema.safeParse(form);
        if (!parsed.success) {
          const errs: Record<string, string> = {};
          for (const i of parsed.error.issues) errs[String(i.path[0])] ??= i.message;
          setFields(errs);
          return;
        }
        run(async () => {
          await api("/api/auth/register", { method: "POST", body: parsed.data });
          router.replace(next);
          router.refresh();
        });
      }}
    >
      <FormError message={error} />
      <Field label="Display name" name="displayName" autoComplete="name" value={form.displayName} onChange={set("displayName")} error={fields.displayName} />
      <Field
        label="Username"
        name="username"
        autoComplete="username"
        autoCapitalize="none"
        spellCheck={false}
        value={form.username}
        onChange={set("username")}
        error={fields.username}
        hint="3–30 letters, numbers or underscores. Shown on routes you share."
      />
      <Field label="Email" name="email" type="email" autoComplete="email" inputMode="email" value={form.email} onChange={set("email")} error={fields.email} />
      <Field
        label="Password"
        name="password"
        type="password"
        autoComplete="new-password"
        value={form.password}
        onChange={set("password")}
        error={fields.password}
        hint="At least 10 characters."
      />
      <Button type="submit" size="lg" disabled={pending} className="mt-1 w-full">
        {pending ? "Creating account…" : "Create account"}
      </Button>
      <p className="text-center text-sm text-muted-foreground">
        Already riding with us?{" "}
        <Link href="/login" className="font-medium text-foreground underline-offset-4 hover:underline">
          Sign in
        </Link>
      </p>
    </form>
  );
}
