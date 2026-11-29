import { FileBrowser } from '@/components/file-browser';
import { PreviewPane } from '@/components/preview-pane';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import type { Chat, SandboxStatus } from '@/lib/api';
import { cn } from '@/lib/utils';

const STATUS: Record<SandboxStatus, { label: string; dot: string }> = {
  none: { label: 'No sandbox yet', dot: 'bg-muted-foreground/40' },
  starting: { label: 'Starting sandbox…', dot: 'animate-pulse bg-amber-500' },
  ready: { label: 'Sandbox ready', dot: 'bg-emerald-500' },
  error: { label: 'Sandbox error', dot: 'bg-destructive' },
};

/** The chat's sandbox: its status, a live preview of the app, and its files. */
export function WorkspacePanel({ chat }: { chat: Chat }) {
  const status = STATUS[chat.sandboxStatus];
  const ready = chat.sandboxStatus === 'ready';
  return (
    <aside className="hidden w-2/5 max-w-2xl min-w-80 flex-col border-l lg:flex">
      <Tabs
        defaultValue="preview"
        className="flex min-h-0 flex-1 flex-col gap-0"
      >
        <div className="flex h-12 shrink-0 items-center gap-3 border-b px-3">
          <TabsList>
            <TabsTrigger value="preview">Preview</TabsTrigger>
            <TabsTrigger value="files">Files</TabsTrigger>
          </TabsList>
          <span
            className="ml-auto flex items-center gap-1.5 text-xs text-muted-foreground"
            title={chat.sandboxError ?? undefined}
          >
            <span className={cn('size-2 rounded-full', status.dot)} />
            {status.label}
          </span>
        </div>
        {/* Kept mounted while hidden, so switching tabs doesn't reload the app. */}
        <TabsContent
          value="preview"
          forceMount
          className="flex min-h-0 flex-1 flex-col data-[state=inactive]:hidden"
        >
          {ready ? <PreviewPane chatId={chat.id} /> : <NotReady chat={chat} />}
        </TabsContent>
        <TabsContent value="files" className="flex min-h-0 flex-1 flex-col">
          {ready ? <FileBrowser chatId={chat.id} /> : <NotReady chat={chat} />}
        </TabsContent>
      </Tabs>
    </aside>
  );
}

function NotReady({ chat }: { chat: Chat }) {
  return (
    <p className="m-auto max-w-64 p-6 text-center text-sm text-muted-foreground">
      {chat.sandboxStatus === 'error'
        ? `The sandbox failed: ${chat.sandboxError ?? 'unknown error'}`
        : chat.sandboxStatus === 'starting'
          ? 'The sandbox is starting…'
          : 'No sandbox yet. Send a message and the agent gets one.'}
    </p>
  );
}
