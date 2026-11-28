import { describe, expect, it } from "vitest";
import { loginSchema, registerSchema } from "@/lib/validation/auth";
import { preferencesSchema, updatePreferencesSchema } from "@/lib/validation/profile";
import { safeNext } from "@/features/auth/use-form-submit";

const valid = { username: "moto_fan", displayName: "Moto Fan", email: "Fan@Example.com ", password: "long-enough-pw" };

describe("registerSchema", () => {
  it("accepts and normalises valid input", () => {
    const r = registerSchema.parse(valid);
    expect(r.email).toBe("fan@example.com");
  });
  it.each([
    ["username too short", { username: "ab" }],
    ["username with spaces", { username: "moto fan" }],
    ["reserved username", { username: "Admin" }],
    ["invalid email", { email: "not-an-email" }],
    ["short password", { password: "short" }],
    ["empty display name", { displayName: "  " }],
  ])("rejects %s", (_, patch) => {
    expect(registerSchema.safeParse({ ...valid, ...patch }).success).toBe(false);
  });
});

describe("loginSchema", () => {
  it("requires both fields", () => {
    expect(loginSchema.safeParse({ identifier: "", password: "x" }).success).toBe(false);
    expect(loginSchema.safeParse({ identifier: "rider", password: "x" }).success).toBe(true);
  });
});

describe("preferences", () => {
  it("bounds the stop notice distance", () => {
    expect(updatePreferencesSchema.safeParse({ stopApproachNoticeM: 50 }).success).toBe(false);
    expect(updatePreferencesSchema.safeParse({ stopApproachNoticeM: 1000 }).success).toBe(true);
  });
  it("rejects unknown off-route strategies", () => {
    expect(preferencesSchema.shape.offRouteStrategy.safeParse("teleport").success).toBe(false);
  });
});

describe("safeNext (open-redirect guard)", () => {
  it.each([
    [null, "/dashboard"],
    ["/settings", "/settings"],
    ["/routes/abc?x=1", "/routes/abc?x=1"],
    ["https://evil.example", "/dashboard"],
    ["//evil.example", "/dashboard"],
    ["/\\evil.example", "/dashboard"],
  ])("%s → %s", (input, expected) => {
    expect(safeNext(input)).toBe(expected);
  });
});
