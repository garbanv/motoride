"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { CameraIcon, Trash2Icon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Textarea } from "@/components/ui/textarea";
import { Field, FormError } from "@/components/forms/field";
import { UserAvatar } from "@/components/app-shell/user-menu";
import { api, ApiError } from "@/lib/api/client";
import { useFormSubmit } from "@/features/auth/use-form-submit";
import type { CurrentUser } from "@/server/auth/current-user";
import { Section } from "./section";

export function ProfileForm({ user }: { user: CurrentUser }) {
  const router = useRouter();
  const [form, setForm] = useState({
    displayName: user.displayName,
    username: user.username,
    bio: user.bio ?? "",
    profileVisibility: user.profileVisibility === "private" ? "private" : "public",
  });
  const [avatarUrl, setAvatarUrl] = useState(user.avatarUrl);
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const { pending, error, fields, run } = useFormSubmit();

  async function uploadAvatar(file: File) {
    setUploading(true);
    try {
      const body = new FormData();
      body.append("file", file);
      const res = await api<{ avatarUrl: string }>("/api/me/avatar", { method: "POST", body });
      setAvatarUrl(res.avatarUrl);
      toast.success("Profile picture updated");
      router.refresh();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Upload failed");
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  async function removeAvatar() {
    await api("/api/me/avatar", { method: "DELETE" });
    setAvatarUrl(null);
    router.refresh();
  }

  return (
    <div className="grid gap-5">
      <Section title="Profile picture">
        <div className="flex items-center gap-5">
          <UserAvatar user={{ ...user, avatarUrl, displayName: form.displayName || user.displayName }} className="size-20 text-xl" />
          <div className="flex flex-wrap gap-2">
            <input
              ref={fileRef}
              type="file"
              accept="image/jpeg,image/png,image/webp,image/heic,image/heif,image/avif"
              className="sr-only"
              id="avatar-file"
              aria-label="Profile picture file"
              tabIndex={-1}
              onChange={(e) => e.target.files?.[0] && uploadAvatar(e.target.files[0])}
            />
            <Button variant="secondary" disabled={uploading} onClick={() => fileRef.current?.click()}>
              <CameraIcon /> {uploading ? "Uploading…" : avatarUrl ? "Change" : "Upload"}
            </Button>
            {avatarUrl && (
              <Button variant="ghost" onClick={removeAvatar} disabled={uploading}>
                <Trash2Icon /> Remove
              </Button>
            )}
          </div>
        </div>
        <p className="mt-3 text-sm text-muted-foreground">Location data is stripped from uploaded photos.</p>
      </Section>

      <Section title="About you" description={`Your public profile: /u/${user.username}`}>
        <form
          className="grid gap-5"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            run(async () => {
              await api("/api/me", { method: "PATCH", body: { ...form, bio: form.bio || null } });
              toast.success("Profile saved");
              router.refresh();
            });
          }}
        >
          <FormError message={error} />
          <Field label="Display name" value={form.displayName} onChange={(e) => setForm({ ...form, displayName: e.target.value })} error={fields.displayName} />
          <Field
            label="Username"
            autoCapitalize="none"
            spellCheck={false}
            value={form.username}
            onChange={(e) => setForm({ ...form, username: e.target.value })}
            error={fields.username}
          />
          <div className="grid gap-1.5">
            <Label htmlFor="bio">Bio</Label>
            <Textarea id="bio" rows={3} maxLength={500} value={form.bio} onChange={(e) => setForm({ ...form, bio: e.target.value })} placeholder="What do you ride? Favourite roads?" />
            {fields.bio && <p className="text-sm text-destructive">{fields.bio}</p>}
          </div>
          <fieldset className="grid gap-2">
            <legend className="mb-1 text-sm font-medium">Profile visibility</legend>
            <RadioGroup
              value={form.profileVisibility}
              onValueChange={(v) => setForm({ ...form, profileVisibility: v as "public" | "private" })}
              className="grid gap-2 sm:grid-cols-2"
            >
              {[
                { v: "public", t: "Public", d: "Anyone can see your profile and public routes." },
                { v: "private", t: "Private", d: "Only you. Shared links still work." },
              ].map((o) => (
                <Label key={o.v} htmlFor={`vis-${o.v}`} className="flex cursor-pointer items-start gap-3 rounded-xl border p-3 font-normal has-[[data-state=checked]]:border-primary">
                  <RadioGroupItem id={`vis-${o.v}`} value={o.v} className="mt-0.5" />
                  <span>
                    <span className="block font-medium">{o.t}</span>
                    <span className="block text-sm text-muted-foreground">{o.d}</span>
                  </span>
                </Label>
              ))}
            </RadioGroup>
          </fieldset>
          <Button type="submit" disabled={pending} className="justify-self-start">
            {pending ? "Saving…" : "Save profile"}
          </Button>
        </form>
      </Section>
    </div>
  );
}
