# Sitemap

Two screens and the X-ray rail. Plain `@arki/ui` (atelier tokens) and a plain layout; no visual design work
yet. Each screen has a short prompt for Claude Design.

## `/` Console

Send form with the chaos switches, the worker panel (state, pid, Kill / Stop / Start), the dispatch table,
the journal timeline and the backoff timeline side by side, the partner inbox and the provider outbox, and the
live doctor.

### Claude Design prompt

Design an operations console for a document-dispatch service with a chaos panel. Left: a send form (title,
recipient, body) and a grid of eight fault switches, each with a one-line hint. Right: a worker card with a
state badge, a pid, and three buttons (Kill, red; Stop; Start). Below: a dispatch table with status, mail,
webhook and attempts columns; two event timelines side by side (journal, backoff) in a dense monospace list;
two small lists for what the partner and the mail provider received; a diagnostics card. Calm, technical,
readable at a glance. Light and dark.

## `/dispatches/$id` Incident

The dispatch's statuses, its full journal, and the incident tools: Explain this incident, Draft a timeline,
or the "Set up a provider" screen when no model is ready.

### Claude Design prompt

Design an incident page for one dispatch. Header: title, id, four status badges. Then the dispatch's journal
as a numbered event list. Then an incident card with two actions (Explain, Draft a timeline); the explanation
is a summary, a likely cause and a short list of what the code did; the drafted timeline cites event numbers.
When no AI provider is ready, the card is replaced by a setup notice with two options (local Ollama, hosted).

## X-ray rail

Docked right on both screens: every request, journal command, query and AI call as spans, live.

### Claude Design prompt

Design a narrow live trace rail docked at the right: traces grouped per click, a waterfall of spans with
package chips, and events (SQL, AI calls with model, tokens and cost) under each span.
