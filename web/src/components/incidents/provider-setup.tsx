import { Alert, AlertDescription, AlertTitle } from '@arki/ui/alert';
import { Button } from '@arki/ui/button';

type ProviderSetupProps = {
  provider: 'ollama' | 'openai';
  model: string;
  problem: 'unreachable' | 'model_missing' | 'missing_key';
  checking: boolean;
  onCheckAgain: () => void;
};

const HEADLINES = {
  unreachable: 'Ollama is not answering',
  model_missing: 'The model is not installed',
  missing_key: 'OpenAI needs an API key',
} as const satisfies Record<ProviderSetupProps['problem'], string>;

/**
 * The "set up a provider" screen. The studio never invents a collection: with
 * no model to call, it says what is missing and how to fix it.
 */
export function ProviderSetup({ provider, model, problem, checking, onCheckAgain }: ProviderSetupProps) {
  return (
    <section aria-labelledby="provider-setup" className="flex max-w-2xl flex-col gap-6">
      <Alert>
        <AlertTitle id="provider-setup">Set up a provider</AlertTitle>
        <AlertDescription>
          {HEADLINES[problem]} ({provider} · {model}). The studio drafts collections with a real model, so it waits
          until one is ready.
        </AlertDescription>
      </Alert>
      <ol className="flex list-decimal flex-col gap-3 pl-5 text-sm text-muted-foreground">
        <li>
          Local, free: install{' '}
          <a href="https://ollama.com" className="underline">
            Ollama
          </a>
          , then run <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs">ollama pull {model}</code>.
        </li>
        <li>
          Hosted: start the app with{' '}
          <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs">LLM_PROVIDER=openai OPENAI_API_KEY=…</code>
          . The key stays on the server.
        </li>
      </ol>
      <div>
        <Button variant="outline" onClick={onCheckAgain} disabled={checking}>
          {checking ? 'Checking…' : 'Check again'}
        </Button>
      </div>
    </section>
  );
}
