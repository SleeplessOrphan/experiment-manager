import { forecastingJob } from "../jobs/forecasting/job";
import { promptTuningJob } from "../jobs/prompt-tuning/job";
import type { Job } from "./job";

/** Every job the manager can run. A new job is one new folder under jobs/ and one line here. */
const JOBS: Record<string, Job<any>> = {
  "prompt-tuning": promptTuningJob,
  forecasting: forecastingJob,
};

export function getJob(name: string): Job<unknown> {
  const job = JOBS[name];
  if (!job) throw new Error(`Unknown job "${name}". Known: ${Object.keys(JOBS).join(", ")}`);
  return job;
}
