import { pgSchema } from '@arki/db/pg';

import { APP_KEY } from '../info';

/** All tables live in their own Postgres schema, never in `public`. */
export const schema = pgSchema(APP_KEY);
