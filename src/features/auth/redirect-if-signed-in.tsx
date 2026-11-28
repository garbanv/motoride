import { redirect } from "next/navigation";
import { getCurrentUser } from "@/server/auth/current-user";

/** Server-validated: only redirects when the session is actually valid. Render inside <Suspense>. */
export async function RedirectIfSignedIn({ to = "/dashboard" }: { to?: string }) {
  if (await getCurrentUser()) redirect(to);
  return null;
}
