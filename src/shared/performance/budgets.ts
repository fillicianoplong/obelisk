/** Performance targets from the SRS (NFR-01 through NFR-04). */

export const NFR_BUDGET_MS = {
  'NFR-01': 3_000,
  'NFR-02': 50,
  'NFR-03': 1_000,
  'NFR-04': 10_000,
} as const;

export type PerformanceNfr = keyof typeof NFR_BUDGET_MS;