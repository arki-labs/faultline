import { reviveRpcError } from '@arki/failure/orpc';
import { AiGenerationFailed, AiProviderMissing } from '@faultline/backend/ai/failures';

/**
 * Turn a caught oRPC error back into the AI failure the server returned, or
 * `undefined` for anything else (a bug, which the error boundary shows).
 */
export function reviveAiFailure(error: unknown) {
  const failure = reviveRpcError(error, [AiProviderMissing, AiGenerationFailed]);
  if (failure === undefined) return undefined;
  if (AiProviderMissing.is(failure) || AiGenerationFailed.is(failure)) return failure;
  return undefined;
}
