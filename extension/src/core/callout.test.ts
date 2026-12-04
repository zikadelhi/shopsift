import { describe, expect, it, vi } from 'vitest';
import { createAdvisorCallout } from './callout';

describe('advisor callout', () => {
  it('removes itself after a successful panel open without persisting dismissal', async () => {
    const dismiss = vi.fn().mockResolvedValue(undefined);
    const callout = createAdvisorCallout(document, {
      openPanel: vi.fn().mockResolvedValue(true),
      dismiss,
    });
    document.body.append(callout);

    callout.querySelector('button')?.click();
    await vi.waitFor(() => expect(callout.isConnected).toBe(false));

    expect(dismiss).not.toHaveBeenCalled();
  });

  it('replaces the open action with the toolbar fallback when gesture is denied', async () => {
    const callout = createAdvisorCallout(document, {
      openPanel: vi.fn().mockResolvedValue(false),
      dismiss: vi.fn().mockResolvedValue(undefined),
    });
    document.body.append(callout);

    callout.querySelector('button')?.click();
    await vi.waitFor(() =>
      expect(callout.textContent).toContain(
        'Click the ShopSift icon in your toolbar',
      ),
    );

    expect(callout.querySelector('button')?.textContent).not.toBe(
      'Open the advisor',
    );
    expect(callout.isConnected).toBe(true);
  });
});
