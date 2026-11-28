/**
 * Sign-up mode. "closed" while testing with a few riders: accounts are created by the owner with
 * `create-user` (see docs/05-deployment.md). Public, so pages can hide the sign-up links.
 */
export const REGISTRATION_OPEN = (process.env.NEXT_PUBLIC_REGISTRATION ?? "open") !== "closed";
