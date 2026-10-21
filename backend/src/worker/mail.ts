import { z } from 'zod';

import type { MailTransport } from '@arki/mail';
import { isFailure } from '@arki/failure';
import { createClient } from '@arki/http/client';
import { defineTemplate, MailRejected, MailUncertain } from '@arki/mail';

import type { EndpointFault } from '../protocol';
import { env } from '../env';
import { CHAOS_HEADER, ProviderRefused, providerSendRoute, WORKER_SECRET_HEADER } from '../protocol';

/** How long the transport waits for the provider. A slower answer is a `MailUncertain`. */
export const MAIL_TIMEOUT_MS = 1_500;

/** The mail every dispatch sends to its recipient. */
export const documentMail = defineTemplate({
  name: 'document',
  input: z.object({ title: z.string(), body: z.string() }),
  subject: data => `Document: ${data.title}`,
  text: data => data.body,
});

/**
 * A `@arki/mail` transport for the demo's fake provider (`/api/hooks/provider/mail`).
 * It maps the answers the way the package's own HTTP transports do:
 * a refusal is `MailRejected`, a lost or late answer is `MailUncertain`,
 * because the provider may have taken the mail anyway.
 *
 * `fault` is the chaos the job asked for; the fake provider acts it out.
 */
export function providerTransport(fault: EndpointFault | undefined): MailTransport {
  const send = createClient(providerSendRoute, { baseUrl: env.WEB_ORIGIN, timeoutMs: MAIL_TIMEOUT_MS });
  return {
    id: 'faultline-provider',
    async send(message, options) {
      const key = options.idempotencyKey ?? '';
      const to = typeof message.to === 'string' ? message.to : message.to.join(', ');
      const result = await send(
        {
          headers: {
            [WORKER_SECRET_HEADER]: env.WORKER_SECRET,
            'idempotency-key': key,
            ...(fault ? { [CHAOS_HEADER]: fault } : {}),
          },
          body: { from: message.from, to, subject: message.subject, text: message.text },
        },
        options.signal ? { signal: options.signal } : {},
      );
      if (ProviderRefused.is(result)) {
        return MailRejected({ transport: 'faultline-provider', retryable: false, upstreamStatus: 422 });
      }
      if (isFailure(result)) return MailUncertain({ transport: 'faultline-provider', detail: result.code });
      return {
        id: result.id,
        transport: 'faultline-provider',
        status: 'accepted',
        recipients: [{ address: to, status: 'accepted' }],
      };
    },
  };
}
