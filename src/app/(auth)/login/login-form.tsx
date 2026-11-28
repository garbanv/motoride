"use client";

import Link from "next/link";
import { REGISTRATION_OPEN } from "@/lib/registration";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Field, FormError } from "@/components/forms/field";
import { api } from "@/lib/api/client";
import { safeNext, useFormSubmit } from "@/features/auth/use-form-submit";

export function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const next = safeNext(params.get("next"));
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const { pending, error, fields, run } = useFormSubmit();

  return (
    <form
      className="grid gap-5"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        run(async () => {
          await api("/api/auth/login", { method: "POST", body: { identifier, password } });
          router.replace(next);
          router.refresh();
        });
      }}
    >
      <FormError message={error} />
      <Field
        label="Email or username"
        name="identifier"
        autoComplete="username"
        autoCapitalize="none"
        required
        value={identifier}
        onChange={(e) => setIdentifier(e.target.value)}
        error={fields.identifier}
      />
      <Field
        label="Password"
        name="password"
        type="password"
        autoComplete="current-password"
        required
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        error={fields.password}
        labelAside={
          <Link href="/forgot-password" className="text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">
            Forgot password?
          </Link>
        }
      />
      <Button type="submit" size="lg" disabled={pending} className="mt-1 w-full">
        {pending ? "Signing in…" : "Sign in"}
      </Button>
      {REGISTRATION_OPEN && <p className="text-center text-sm text-muted-foreground">
        New here?{" "}
        <Link href={`/register${next !== "/dashboard" ? `?next=${encodeURIComponent(next)}` : ""}`} className="font-medium text-foreground underline-offset-4 hover:underline">
          Create an account
        </Link>
      </p>}
    </form>
  );
}
