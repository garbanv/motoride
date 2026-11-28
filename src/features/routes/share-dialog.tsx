"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { CheckIcon, CopyIcon, GlobeIcon, LinkIcon, LockIcon, Share2Icon, Trash2Icon, UserPlusIcon, XIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { api, ApiError } from "@/lib/api/client";
import type { Visibility } from "@/lib/validation/profile";
import { cn } from "@/lib/utils";

type Link = { id: string; token: string; allowCopy: boolean; expiresAt: string | null; viewCount: number; createdAt: string };
type SharedUser = { userId: string; username: string; displayName: string };

const VIS: { v: Visibility; icon: typeof LockIcon; title: string; desc: string }[] = [
  { v: "private", icon: LockIcon, title: "Private", desc: "Only you, plus anyone you share a link with" },
  { v: "unlisted", icon: LinkIcon, title: "Unlisted", desc: "Signed-in riders with the route's address; not in Explore" },
  { v: "public", icon: GlobeIcon, title: "Public", desc: "Listed in Explore and on your profile" },
];

export function ShareDialog({ routeId, visibility: initial }: { routeId: string; visibility: Visibility }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [visibility, setVis] = useState(initial);
  const [links, setLinks] = useState<Link[] | null>(null);
  const [users, setUsers] = useState<SharedUser[]>([]);
  const [allowCopy, setAllowCopy] = useState(true);
  const [expiry, setExpiry] = useState("never");
  const [username, setUsername] = useState("");
  const [userError, setUserError] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  const load = async () => {
    const res = await api<{ links: Link[]; users: SharedUser[] }>(`/api/routes/${routeId}/shares`);
    setLinks(res.links);
    setUsers(res.users);
  };

  const fail = (err: unknown) => toast.error(err instanceof ApiError ? err.message : "Something went wrong");
  const urlFor = (token: string) => `${window.location.origin}/s/${token}`;

  const changeVisibility = async (v: Visibility) => {
    const prev = visibility;
    setVis(v);
    try {
      await api(`/api/routes/${routeId}/visibility`, { method: "PATCH", body: { visibility: v } });
      router.refresh();
    } catch (err) {
      setVis(prev);
      fail(err);
    }
  };

  const createLink = async () => {
    try {
      const { link } = await api<{ link: Link }>(`/api/routes/${routeId}/shares`, {
        method: "POST",
        body: { allowCopy, expiresInDays: expiry === "never" ? null : Number(expiry) },
      });
      setLinks((l) => [link, ...(l ?? [])]);
      await copy(link.token);
    } catch (err) {
      fail(err);
    }
  };

  const copy = async (token: string) => {
    const url = urlFor(token);
    try {
      if (navigator.share && /Android|iPhone|iPad/i.test(navigator.userAgent)) await navigator.share({ url, title: "MotoRide route" });
      else await navigator.clipboard.writeText(url);
      setCopied(token);
      setTimeout(() => setCopied(null), 2000);
    } catch {
      /* share sheet dismissed */
    }
  };

  return (
    <>
      <Button
        size="lg"
        variant="outline"
        onClick={() => {
          setOpen(true);
          void load().catch(fail);
        }}
      >
        <Share2Icon /> Share
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="font-display text-2xl uppercase">Share route</DialogTitle>
            <DialogDescription>Choose who can find it, send a link, or share it with riders you know.</DialogDescription>
          </DialogHeader>

          <section className="grid gap-2">
            <h3 className="text-sm font-semibold">Visibility</h3>
            <RadioGroup value={visibility} onValueChange={(v) => changeVisibility(v as Visibility)} className="grid gap-2">
              {VIS.map((o) => (
                <Label key={o.v} htmlFor={`vis-${o.v}`} className="flex cursor-pointer items-start gap-3 rounded-xl border p-3 font-normal has-[[data-state=checked]]:border-primary">
                  <RadioGroupItem id={`vis-${o.v}`} value={o.v} className="mt-0.5" />
                  <o.icon className="mt-0.5 size-4 text-muted-foreground" />
                  <span>
                    <span className="block font-medium">{o.title}</span>
                    <span className="block text-sm text-muted-foreground">{o.desc}</span>
                  </span>
                </Label>
              ))}
            </RadioGroup>
          </section>

          <section className="grid gap-3">
            <h3 className="text-sm font-semibold">Share links</h3>
            <p className="-mt-2 text-sm text-muted-foreground">Anyone with a link can view the route, even when it&apos;s private. Revoke a link to turn it off.</p>
            <div className="flex flex-wrap items-center gap-3">
              <label className="flex items-center gap-2 text-sm">
                <Switch checked={allowCopy} onCheckedChange={setAllowCopy} aria-label="Allow copying" /> Allow copying
              </label>
              <Select value={expiry} onValueChange={setExpiry}>
                <SelectTrigger className="h-9 w-36" aria-label="Link expiry">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="never">Never expires</SelectItem>
                  <SelectItem value="1">Expires in 1 day</SelectItem>
                  <SelectItem value="7">Expires in 7 days</SelectItem>
                  <SelectItem value="30">Expires in 30 days</SelectItem>
                </SelectContent>
              </Select>
              <Button onClick={createLink} className="ml-auto">
                <LinkIcon /> Create link
              </Button>
            </div>
            {links && links.length > 0 && (
              <ul className="grid gap-2" aria-label="Active share links">
                {links.map((l) => (
                  <li key={l.id} className="flex items-center gap-2 rounded-lg border p-2 text-sm">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-mono text-xs">/s/{l.token}</span>
                      <span className="block text-xs text-muted-foreground">
                        {l.allowCopy ? "Can copy" : "View only"} · {l.viewCount} views
                        {l.expiresAt ? ` · expires ${new Date(l.expiresAt).toLocaleDateString()}` : ""}
                      </span>
                    </span>
                    <Button size="sm" variant="secondary" onClick={() => copy(l.token)} aria-label="Copy link">
                      {copied === l.token ? <CheckIcon /> : <CopyIcon />}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      aria-label="Revoke link"
                      onClick={async () => {
                        try {
                          await api(`/api/shares/${l.id}`, { method: "DELETE" });
                          setLinks((x) => x?.filter((y) => y.id !== l.id) ?? null);
                          toast.success("Link revoked");
                        } catch (err) {
                          fail(err);
                        }
                      }}
                    >
                      <Trash2Icon />
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="grid gap-3">
            <h3 className="text-sm font-semibold">Share with riders</h3>
            <form
              className="flex gap-2"
              onSubmit={async (e) => {
                e.preventDefault();
                setUserError(null);
                try {
                  const { user } = await api<{ user: SharedUser }>(`/api/routes/${routeId}/shares/users`, { method: "POST", body: { username: username.trim() } });
                  setUsers((u) => [user, ...u.filter((x) => x.userId !== user.userId)]);
                  setUsername("");
                } catch (err) {
                  setUserError(err instanceof ApiError ? (err.fields?.username ?? err.message) : "Couldn't share");
                }
              }}
            >
              <Input value={username} onChange={(e) => setUsername(e.target.value)} placeholder="Username" autoCapitalize="none" aria-label="Rider's username" aria-invalid={!!userError || undefined} />
              <Button type="submit" disabled={!username.trim()}>
                <UserPlusIcon /> Share
              </Button>
            </form>
            {userError && <p className="-mt-1 text-sm text-destructive">{userError}</p>}
            {users.length > 0 && (
              <ul className="grid gap-1.5" aria-label="Riders with access">
                {users.map((u) => (
                  <li key={u.userId} className={cn("flex items-center justify-between rounded-lg border px-3 py-2 text-sm")}>
                    <span>
                      <span className="font-medium">{u.displayName}</span> <span className="text-muted-foreground">@{u.username}</span>
                    </span>
                    <Button
                      size="icon-sm"
                      variant="ghost"
                      aria-label={`Stop sharing with ${u.username}`}
                      onClick={async () => {
                        try {
                          await api(`/api/routes/${routeId}/shares/users/${u.userId}`, { method: "DELETE" });
                          setUsers((x) => x.filter((y) => y.userId !== u.userId));
                        } catch (err) {
                          fail(err);
                        }
                      }}
                    >
                      <XIcon />
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </DialogContent>
      </Dialog>
    </>
  );
}
