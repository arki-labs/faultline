import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';

import { Button } from '@arki/ui/button';
import { Input } from '@arki/ui/input';
import { Label } from '@arki/ui/label';
import { Textarea } from '@arki/ui/textarea';
import type { ChaosFlag } from '@faultline/backend/chaos';
import { CHAOS_FLAGS } from '@faultline/backend/chaos';

import { orpc } from '~/lib/orpc/client';
import { CHAOS_LABELS } from './chaos-labels';

/** Send a document, with the chaos switches armed for this one send. */
export function SendForm() {
  const queryClient = useQueryClient();
  const [title, setTitle] = useState('Q3 delivery report');
  const [recipient, setRecipient] = useState('ops@partner.example');
  const [body, setBody] = useState('Shipments are on time. Two carriers missed their window.');
  const [chaos, setChaos] = useState<ReadonlySet<ChaosFlag>>(new Set());

  const send = useMutation(
    orpc.dispatch.send.mutationOptions({
      onSuccess: result => {
        if (result.queued) toast.success(`Queued ${result.id}`);
        else toast.error(`Not queued: ${result.reason}`);
        void queryClient.invalidateQueries();
      },
    }),
  );

  const toggle = (flag: ChaosFlag, on: boolean) => {
    const next = new Set(chaos);
    if (on) next.add(flag);
    else next.delete(flag);
    setChaos(next);
  };

  return (
    <section aria-labelledby="send-title" className="flex flex-col gap-4 rounded-lg border border-border p-5">
      <h2 id="send-title" className="text-lg font-semibold">
        Send a document
      </h2>
      <form
        className="flex flex-col gap-4"
        onSubmit={event => {
          event.preventDefault();
          send.mutate({ title, recipient, body, chaos: [...chaos] });
        }}
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="doc-title">Title</Label>
            <Input
              id="doc-title"
              value={title}
              onChange={event => {
                setTitle(event.target.value);
              }}
              required
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="doc-recipient">Recipient</Label>
            <Input
              id="doc-recipient"
              type="email"
              value={recipient}
              onChange={event => {
                setRecipient(event.target.value);
              }}
              required
            />
          </div>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="doc-body">Body</Label>
          <Textarea
            id="doc-body"
            rows={3}
            value={body}
            onChange={event => {
              setBody(event.target.value);
            }}
          />
        </div>
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-sm font-medium">Chaos for this send</legend>
          <div className="grid gap-2 sm:grid-cols-2">
            {CHAOS_FLAGS.map(flag => (
              <label key={flag} className="flex items-start gap-2 rounded-md border border-border/70 p-2 text-sm">
                <input
                  type="checkbox"
                  className="mt-1"
                  checked={chaos.has(flag)}
                  onChange={event => {
                    toggle(flag, event.target.checked);
                  }}
                />
                <span>
                  <span className="font-medium">{CHAOS_LABELS[flag].label}</span>
                  <span className="block text-xs text-muted-foreground">{CHAOS_LABELS[flag].hint}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
        <div>
          <Button type="submit" disabled={send.isPending}>
            {send.isPending ? 'Sending…' : 'Send document'}
          </Button>
        </div>
      </form>
    </section>
  );
}
