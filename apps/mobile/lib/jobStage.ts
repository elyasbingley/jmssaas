import type { JobLifecycleStage } from "@jmssaas/shared";

// PowerSync reads both flags from SQLite as integers. Convert them before
// the editor initialises its switch or validates an untouched stage.
export type LocalJobStage = Omit<JobLifecycleStage, "is_closed" | "is_system_default"> & {
  is_closed: boolean | 0 | 1;
  is_system_default: boolean | 0 | 1;
};

export function readJobStage(row: LocalJobStage): JobLifecycleStage {
  return {
    ...row,
    is_closed: Boolean(row.is_closed),
    is_system_default: Boolean(row.is_system_default),
  };
}
