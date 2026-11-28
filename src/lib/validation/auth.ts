import { z } from "zod";

/** Shared between client forms and route handlers. */

const RESERVED_USERNAMES = new Set([
  "admin", "api", "app", "auth", "dashboard", "explore", "login", "logout", "me", "motoride",
  "navigate", "register", "root", "routes", "settings", "support", "system", "u",
]);

export const usernameSchema = z
  .string()
  .trim()
  .min(3, "At least 3 characters")
  .max(30, "At most 30 characters")
  .regex(/^[a-zA-Z0-9_]+$/, "Letters, numbers and underscores only")
  .refine((v) => !RESERVED_USERNAMES.has(v.toLowerCase()), "This username is reserved");

export const emailSchema = z.string().trim().toLowerCase().max(254).pipe(z.email("Enter a valid email"));

export const passwordSchema = z
  .string()
  .min(10, "At least 10 characters")
  .max(200, "At most 200 characters");

export const displayNameSchema = z.string().trim().min(1, "Required").max(60, "At most 60 characters");

export const registerSchema = z.object({
  username: usernameSchema,
  displayName: displayNameSchema,
  email: emailSchema,
  password: passwordSchema,
});
export type RegisterInput = z.infer<typeof registerSchema>;

export const loginSchema = z.object({
  // Accept either email or username.
  identifier: z.string().trim().min(1, "Required").max(254),
  password: z.string().min(1, "Required").max(200),
});
export type LoginInput = z.infer<typeof loginSchema>;

export const forgotPasswordSchema = z.object({ email: emailSchema });

export const resetPasswordSchema = z.object({
  token: z.string().min(20).max(200),
  password: passwordSchema,
});

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, "Required").max(200),
  newPassword: passwordSchema,
});
