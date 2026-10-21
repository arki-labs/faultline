import type { ErrorComponentProps } from '@tanstack/react-router';
import { Link, useRouter } from '@tanstack/react-router';

import { Button } from '@arki/ui/button';

export function NotFound() {
  return (
    <div className="mx-auto flex min-h-[60dvh] max-w-md flex-col items-center justify-center gap-4 px-6 text-center">
      <p className="font-serif text-6xl">404</p>
      <p className="text-muted-foreground">That page is not in this drop.</p>
      <Button variant="outline" asChild>
        <Link to="/">Back to the studio</Link>
      </Button>
    </div>
  );
}

export function RouteError({ error, reset }: ErrorComponentProps) {
  const router = useRouter();
  return (
    <div className="mx-auto flex min-h-[60dvh] max-w-md flex-col items-center justify-center gap-4 px-6 text-center">
      <p className="font-serif text-3xl">Something broke.</p>
      <p className="text-muted-foreground">The X-ray rail has the span with the error, if you want to look.</p>
      <pre className="max-w-full overflow-auto rounded-lg bg-muted p-3 text-left font-mono text-xs text-muted-foreground">
        {error instanceof Error ? error.message : String(error)}
      </pre>
      <Button
        variant="outline"
        onClick={() => {
          reset();
          void router.invalidate();
        }}
      >
        Try again
      </Button>
    </div>
  );
}
