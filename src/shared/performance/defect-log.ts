import type { PerformanceNfr } from './budgets.js';
import { NFR_BUDGET_MS } from './budgets.js';

export interface PerformanceDefect {
  nfr: PerformanceNfr;
  actualMs: number;
  budgetMs: number;
  trace: string;
}

const defects: PerformanceDefect[] = [];

export function recordPerformanceDefect(
  nfr: PerformanceNfr,
  actualMs: number,
  trace: string,
): PerformanceDefect {
  const budgetMs = NFR_BUDGET_MS[nfr];
  const defect: PerformanceDefect = { nfr, actualMs, budgetMs, trace };
  if (actualMs > budgetMs) {
    defects.push(defect);
    console.error(`[perf] ${nfr} took ${actualMs.toFixed(1)} ms, budget is ${budgetMs} ms (${trace})`);
  }
  return defect;
}

export function performanceDefects(): readonly PerformanceDefect[] {
  return defects;
}

export function clearPerformanceDefects(): void {
  defects.length = 0;
}