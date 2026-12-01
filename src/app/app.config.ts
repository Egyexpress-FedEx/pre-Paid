import { DOCUMENT } from '@angular/common';
import { provideHttpClient, withFetch } from '@angular/common/http';
import { ApplicationConfig, inject, provideBrowserGlobalErrorListeners } from '@angular/core';
import { provideClientHydration, withNoHttpTransferCache } from '@angular/platform-browser';
import { provideRouter, withViewTransitions } from '@angular/router';
import { routes } from './app.routes';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideRouter(routes, withViewTransitions({
      skipInitialTransition: true,
      onViewTransitionCreated: ({ transition }) => {
        const browser = inject(DOCUMENT).defaultView;
        if (browser?.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
          transition.skipTransition();
        }
      },
    })),
    provideHttpClient(withFetch()),
    provideClientHydration(withNoHttpTransferCache()),
  ],
};
