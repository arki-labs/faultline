import { dispatchFeature } from './features/dispatch/feature';
import { incidents } from './features/incidents/feature';
import { workers } from './features/workers/feature';

/** The single feature list: `composeRouter(features)` builds the oRPC router. */
export const features = [dispatchFeature, workers, incidents] as const;
