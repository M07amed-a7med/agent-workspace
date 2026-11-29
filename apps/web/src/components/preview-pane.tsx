import { ExternalLinkIcon, RotateCwIcon } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
  InputGroupText,
} from '@/components/ui/input-group';
import { Skeleton } from '@/components/ui/skeleton';
import { usePreview } from '@/lib/chats';

/**
 * The chat's app, live: its Vite dev server in the sandbox, in an iframe.
 * Edits show up by themselves through Vite's hot reload. The address bar
 * opens another page of the app; the buttons reload it or open a new tab.
 */
export function PreviewPane({ chatId }: { chatId: string }) {
  const preview = usePreview(chatId);
  const [path, setPath] = useState('/');
  const [draft, setDraft] = useState('/');
  // Changing the iframe's key reloads it.
  const [loads, setLoads] = useState(0);

  if (preview.isPending) return <Skeleton className="m-3 h-40" />;
  if (preview.isError) {
    return (
      <p className="m-auto p-6 text-sm text-destructive">
        {preview.error.message}
      </p>
    );
  }
  if (!preview.data.up) {
    return (
      <p className="m-auto p-6 text-sm text-muted-foreground">
        The app’s dev server is starting…
      </p>
    );
  }

  const { url } = preview.data;
  const src = new URL(path, url).toString();
  const go = (event: FormEvent) => {
    event.preventDefault();
    setPath(draft.startsWith('/') ? draft : `/${draft}`);
    setLoads((count) => count + 1);
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <form
        onSubmit={go}
        className="flex h-10 shrink-0 items-center gap-1 border-b px-1.5"
      >
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          onClick={() => setLoads((count) => count + 1)}
        >
          <RotateCwIcon />
          <span className="sr-only">Reload the preview</span>
        </Button>
        <InputGroup className="h-7">
          <InputGroupAddon>
            <InputGroupText className="font-mono text-xs">
              {new URL(url).host}
            </InputGroupText>
          </InputGroupAddon>
          <InputGroupInput
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            aria-label="Page of the app to open"
            className="font-mono text-xs"
          />
        </InputGroup>
        <Button asChild variant="ghost" size="icon-sm">
          <a href={src} target="_blank" rel="noreferrer">
            <ExternalLinkIcon />
            <span className="sr-only">Open in a new tab</span>
          </a>
        </Button>
      </form>
      <iframe
        key={loads}
        src={src}
        title="Preview of the app"
        className="min-h-0 flex-1 bg-white"
        // The app comes from another origin. Without allow-top-navigation it
        // can't navigate this page away.
        sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-modals allow-downloads"
      />
    </div>
  );
}
