import { feature } from '@arki/dot/feature';

import { incidentsRouter } from './router';

/** AI help on top of the journal: explain an incident, draft its timeline. Code still decides recovery. */
export const incidents = feature('incidents', { router: { incidents: incidentsRouter } });
