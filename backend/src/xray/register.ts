/**
 * Side-effect entry: `import '@faultline/backend/xray/register'` as the very
 * first import of the server entry, before anything that could boot the DOT
 * app.
 */
import { startXrayTelemetry } from './telemetry';

startXrayTelemetry();
