import type { PageTab } from '../shell/tabs/model.js';
import { autosaveEligible, recoveryEligible } from './eligibility.js';
import type { AutosaveScheduler } from './scheduler.js';

export function syncTabAutosave(
  scheduler: AutosaveScheduler,
  recoveryScheduler: AutosaveScheduler,
  tab: PageTab,
): void {
  if (autosaveEligible(tab)) {
    scheduler.sync(tab.id, { revision: tab.revision });
  } else {
    scheduler.cancel(tab.id);
  }
  if (recoveryEligible(tab)) {
    recoveryScheduler.sync(tab.id, { revision: tab.revision });
  } else {
    recoveryScheduler.cancel(tab.id);
  }
}
