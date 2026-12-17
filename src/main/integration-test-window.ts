export function integrationTestWindow(): boolean {
  return process.env.OBELISK_E2E_DOCUMENT === '1'
    || process.argv.some((arg) => arg.startsWith('--remote-debugging-port='));
}

export function integrationTestWindowOnScreen(): boolean {
  return process.env.OBELISK_E2E_ON_SCREEN === '1';
}

export const INTEGRATION_TEST_OFFSCREEN = { x: -8192, y: -8192 } as const;