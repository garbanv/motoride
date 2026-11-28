"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ArchiveIcon, ArchiveRestoreIcon, CopyIcon, DownloadIcon, FolderPlusIcon, MoreHorizontalIcon, NavigationIcon, PencilIcon, Trash2Icon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { api, ApiError } from "@/lib/api/client";
import type { Visibility } from "@/lib/validation/profile";
import { ShareDialog } from "./share-dialog";
import { OfflineButton } from "@/features/offline/offline-button";

type Collection = { id: string; name: string; routeCount: number };

export function RouteActions({
  routeId,
  isOwner,
  archived,
  routeName,
  visibility,
  version,
}: {
  routeId: string;
  isOwner: boolean;
  archived: boolean;
  routeName: string;
  visibility: Visibility;
  version: number;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Something went wrong");
    } finally {
      setBusy(false);
    }
  };

  const duplicate = () =>
    run(async () => {
      const { id } = await api<{ id: string }>(`/api/routes/${routeId}/duplicate`, { method: "POST" });
      toast.success(isOwner ? "Copy created" : "Saved to your routes");
      router.push(`/routes/${id}`);
    });

  return (
    <div className="flex flex-wrap gap-2">
      <Button asChild size="lg">
        <Link href={`/navigate/${routeId}`}>
          <NavigationIcon /> Ride
        </Link>
      </Button>
      {isOwner && (
        <Button asChild size="lg" variant="secondary">
          <Link href={`/routes/${routeId}/edit`}>
            <PencilIcon /> Edit
          </Link>
        </Button>
      )}
      {!isOwner && (
        <Button size="lg" variant="secondary" onClick={duplicate} disabled={busy}>
          <CopyIcon /> Save a copy
        </Button>
      )}
      {isOwner && <ShareDialog routeId={routeId} visibility={visibility} />}
      <Button asChild size="lg" variant="outline">
        <a href={`/api/routes/${routeId}/gpx`} download>
          <DownloadIcon /> GPX
        </a>
      </Button>
      <OfflineButton routeId={routeId} version={version} />
      <CollectionsMenu routeId={routeId} />
      {isOwner && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button size="icon-lg" variant="outline" aria-label="More actions">
              <MoreHorizontalIcon />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={duplicate}>
              <CopyIcon /> Duplicate
            </DropdownMenuItem>
            <DropdownMenuItem
              onSelect={() =>
                run(async () => {
                  await api(`/api/routes/${routeId}/archive`, { method: "POST", body: { archived: !archived } });
                  toast.success(archived ? "Route restored" : "Route archived");
                  router.refresh();
                })
              }
            >
              {archived ? <ArchiveRestoreIcon /> : <ArchiveIcon />} {archived ? "Unarchive" : "Archive"}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem className="text-destructive focus:text-destructive" onSelect={() => setConfirmDelete(true)}>
              <Trash2Icon /> Delete…
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}

      <Dialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete “{routeName}”?</DialogTitle>
            <DialogDescription>
              This permanently deletes the route, its waypoints and its history. Copies other riders saved are not affected. Archive it instead if you
              might want it back.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmDelete(false)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              disabled={busy}
              onClick={() =>
                run(async () => {
                  await api(`/api/routes/${routeId}`, { method: "DELETE" });
                  toast.success("Route deleted");
                  router.replace("/dashboard");
                })
              }
            >
              Delete route
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function CollectionsMenu({ routeId }: { routeId: string }) {
  const router = useRouter();
  const [collections, setCollections] = useState<Collection[] | null>(null);
  const [member, setMember] = useState<Set<string>>(new Set());
  const [newName, setNewName] = useState("");

  const load = async () => {
    const [c, m] = await Promise.all([
      api<{ collections: Collection[] }>("/api/collections"),
      api<{ collectionIds: string[] }>(`/api/routes/${routeId}/collections`),
    ]);
    setCollections(c.collections);
    setMember(new Set(m.collectionIds));
  };

  const toggle = async (id: string, on: boolean) => {
    setMember((s) => {
      const n = new Set(s);
      if (on) n.add(id);
      else n.delete(id);
      return n;
    });
    try {
      await api(`/api/collections/${id}/routes/${routeId}`, { method: on ? "PUT" : "DELETE" });
      router.refresh();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Couldn't update the collection");
      void load();
    }
  };

  return (
    <DropdownMenu onOpenChange={(o) => o && void load()}>
      <DropdownMenuTrigger asChild>
        <Button size="lg" variant="outline">
          <FolderPlusIcon /> Collections
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        <DropdownMenuLabel>Add to collection</DropdownMenuLabel>
        {collections === null ? (
          <div className="px-2 py-1.5 text-sm text-muted-foreground">Loading…</div>
        ) : collections.length === 0 ? (
          <div className="px-2 py-1.5 text-sm text-muted-foreground">No collections yet.</div>
        ) : (
          collections.map((c) => (
            <DropdownMenuCheckboxItem key={c.id} checked={member.has(c.id)} onCheckedChange={(v) => toggle(c.id, !!v)} onSelect={(e) => e.preventDefault()}>
              {c.name}
            </DropdownMenuCheckboxItem>
          ))
        )}
        <DropdownMenuSeparator />
        <form
          className="flex gap-1.5 p-1.5"
          onSubmit={async (e) => {
            e.preventDefault();
            const name = newName.trim();
            if (!name) return;
            try {
              const { collection } = await api<{ collection: Collection }>("/api/collections", { method: "POST", body: { name } });
              setNewName("");
              await toggle(collection.id, true);
              await load();
            } catch (err) {
              toast.error(err instanceof ApiError ? err.message : "Couldn't create the collection");
            }
          }}
        >
          <Input value={newName} onChange={(e) => setNewName(e.target.value)} onKeyDown={(e) => e.stopPropagation()} placeholder="New collection" className="h-9" aria-label="New collection name" />
          <Button type="submit" size="sm" className="h-9">Add</Button>
        </form>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
