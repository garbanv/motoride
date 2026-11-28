import type { Metadata } from "next";
import { Suspense } from "react";
import { ResetPasswordForm } from "./reset-password-form";

export const metadata: Metadata = { title: "Choose a new password" };

export default function ResetPasswordPage() {
  return (
    <>
      <h1 className="text-4xl font-bold uppercase">New password</h1>
      <p className="mt-1 mb-8 text-muted-foreground">You&apos;ll be signed out on every other device.</p>
      <Suspense>
        <ResetPasswordForm />
      </Suspense>
    </>
  );
}
