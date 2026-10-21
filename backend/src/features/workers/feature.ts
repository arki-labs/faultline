import { feature } from '@arki/dot/feature';

import { workersRouter } from './router';

/** The chaos panel's worker controls and the live doctor. */
export const workers = feature('workers', { router: { workers: workersRouter } });
