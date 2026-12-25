import { startApp } from './route';

// Each flow is its own lazy chunk: the helper's phone never downloads traveler code.
void startApp(window.location, window.history, {
  helper: () => import('./helper/helperFlow'),
  traveler: () => import('./traveler/travelerFlow'),
});
