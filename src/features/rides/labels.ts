import type { RideStatus } from "@/server/repositories/rides";

export const RIDE_STATUS_LABEL: Record<RideStatus, string> = {
  active: "In progress",
  paused: "Paused",
  completed: "Completed",
  abandoned: "Ended early",
};

/** How the engine decided a waypoint was done (shown per waypoint; also the data for tuning). */
export const COMPLETION_LABEL: Record<string, string> = {
  passed: "Passed on the line",
  proximity: "Passed nearby",
  rejoined_ahead: "Rejoined further on",
  catch_up: "Caught up after a gap",
  manual_confirm: "Confirmed by you",
  manual_skip: "Skipped by you",
};
