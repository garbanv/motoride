import type { Metadata } from "next";
import { Suspense } from "react";
import { RedirectIfSignedIn } from "@/features/auth/redirect-if-signed-in";
import Link from "next/link";
import { REGISTRATION_OPEN } from "@/lib/registration";
import { RegisterForm } from "./register-form";

export const metadata: Metadata = { title: "Create account" };

export default function RegisterPage() {
  if (!REGISTRATION_OPEN) {
    return (
      <>
        <h1 className="text-4xl font-bold uppercase">Invite only</h1>
        <p className="mt-2 text-muted-foreground">MotoRide is being tested with a few riders. Ask the owner for an account.</p>
        <p className="mt-8">
          <Link href="/login" className="font-medium underline-offset-4 hover:underline">Sign in</Link>
        </p>
      </>
    );
  }
  return (
    <>
      <h1 className="text-4xl font-bold uppercase">Join the ride</h1>
      <p className="mt-1 mb-8 text-muted-foreground">Plan routes, save them, ride them.</p>
      {/* Separate boundaries: the session check must not delay the form. */}
      <Suspense>
        <RedirectIfSignedIn />
      </Suspense>
      <Suspense>
        <RegisterForm />
      </Suspense>
    </>
  );
}
