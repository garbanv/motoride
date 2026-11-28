import type { Metadata } from "next";
import { Suspense } from "react";
import { RedirectIfSignedIn } from "@/features/auth/redirect-if-signed-in";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Sign in" };

export default function LoginPage() {
  return (
    <>
      <h1 className="text-4xl font-bold uppercase">Welcome back</h1>
      <p className="mt-1 mb-8 text-muted-foreground">Sign in to your routes.</p>
      {/* Separate boundaries: the session check must not delay the form. */}
      <Suspense>
        <RedirectIfSignedIn />
      </Suspense>
      <Suspense>
        <LoginForm />
      </Suspense>
    </>
  );
}
