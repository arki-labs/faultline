import { feature } from '@arki/dot/feature';

import { dispatchRouter } from './router';

/**
 * Documents and their delivery. Writes go through the journal
 * (`./journal.ts`); the worker does the sending and reports back.
 */
export const dispatchFeature = feature('dispatch', { router: { dispatch: dispatchRouter } });
