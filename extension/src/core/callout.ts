export interface AdvisorCalloutActions {
  openPanel(): Promise<boolean>;
  dismiss(): Promise<void>;
}

export function createAdvisorCallout(
  document: Document,
  actions: AdvisorCalloutActions,
): HTMLElement {
  const callout = document.createElement('aside');
  callout.dataset.shopsiftCallout = 'true';
  callout.setAttribute('role', 'status');
  callout.setAttribute('aria-label', 'ShopSift advisor');

  const message = document.createElement('p');
  message.textContent = 'ShopSift is on. Ads dimmed.';

  const openButton = document.createElement('button');
  openButton.type = 'button';
  openButton.textContent = 'Open the advisor';
  openButton.addEventListener('click', () => {
    void actions
      .openPanel()
      .then(async (opened) => {
        if (!opened) {
          showToolbarFallback(message, openButton);
          return;
        }
        callout.remove();
      })
      .catch((error: unknown) => {
        console.error('[ShopSift] Could not open the advisor panel.', error);
        showToolbarFallback(message, openButton);
      });
  });

  const dismissButton = document.createElement('button');
  dismissButton.type = 'button';
  dismissButton.textContent = 'Dismiss';
  dismissButton.setAttribute('aria-label', 'Dismiss ShopSift callout');
  dismissButton.addEventListener('click', () => {
    void actions
      .dismiss()
      .then(() => callout.remove())
      .catch((error: unknown) => {
        console.error(
          '[ShopSift] Could not dismiss the advisor callout.',
          error,
        );
      });
  });

  callout.append(message, openButton, dismissButton);
  return callout;
}

function showToolbarFallback(
  message: HTMLElement,
  openButton: HTMLButtonElement,
) {
  message.textContent =
    'ShopSift is on. Click the ShopSift icon in your toolbar to open the advisor.';
  openButton.remove();
}
