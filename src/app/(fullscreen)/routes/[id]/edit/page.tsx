import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { BuilderClient } from "@/features/builder/builder-client";
import { builderInitialFromDocument } from "@/features/builder/from-document";
import { isUuid } from "@/lib/ids";
import { requireUser } from "@/server/auth/current-user";
import { getRouteDocument } from "@/server/repositories/route-documents";
import { getPreferences } from "@/server/repositories/users";

export const metadata: Metadata = { title: "Edit route" };

export default function EditRoutePage({ params }: PageProps<"/routes/[id]/edit">) {
  return (
    <Suspense fallback={<div className="h-dvh" />}>
      <EditRoute params={params} />
    </Suspense>
  );
}

async function EditRoute({ params }: { params: PageProps<"/routes/[id]/edit">["params"] }) {
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const user = await requireUser(`/routes/${id}/edit`);
  const [doc, prefs] = await Promise.all([getRouteDocument(id, user.id, { ownerOnly: true }), getPreferences(user.id)]);
  if (!doc) notFound();
  return <BuilderClient units={prefs.units} initial={builderInitialFromDocument(doc)} />;
}
