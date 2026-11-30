import { FileBrowser } from '@/components/file-browser';
import { PreviewPane } from '@/components/preview-pane';
import { Button } from '@/components/ui/button';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
  SheetTrigger,
} from '@/components/ui/sheet';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import type { Chat, SandboxStatus } from '@/lib/api';
import { cn } from '@/lib/utils';

const STATUS: Record<SandboxStatus, { label: string; dot: string }> = {
  none: { label: 'No sandbox yet', dot: 'bg-muted-foreground/40' },
  starting: { label: 'Starting sandbox…', dot: 'animate-pulse bg-amber-500' },
  ready: { label: 'Sandbox ready', dot: 'bg-emerald-500' },
  error: { label: 'Sandbox error', dot: 'bg-destructive' },
};

/** On wide screens: the chat's workspace, beside the conversation. */
export function WorkspacePanel({ chat }: { chat: Chat }) {
  return (
    <aside className="flex w-2/5 max-w-2xl min-w-80 flex-col border-l">
      <Workspace chat={chat} />
    </aside>
  );
}

/**
 * On narrow screens, where there is no room beside the conversation: a
 * button in the chat header, with the sandbox's status, that opens the
 * workspace in a sheet.
 */
export function WorkspaceSheet({ chat }: { chat: Chat }) {
  const status = STATUS[chat.sandboxStatus];
  return (
    <Sheet>
      <SheetTrigger asChild>
        <Button
          variant="outline"
          size="sm"
          title={status.label}
          aria-label={`Workspace: ${status.label}`}
        >
          <span className={cn('size-2 rounded-full', status.dot)} />
          Workspace
        </Button>
      </SheetTrigger>
      <SheetContent className="gap-0 data-[side=right]:w-full data-[side=right]:sm:max-w-xl">
        <SheetTitle className="sr-only">Workspace</SheetTitle>
        <SheetDescription className="sr-only">
          The chat’s sandbox: a live preview of the app, and its files.
        </SheetDescription>
        <Workspace chat={chat} inSheet />
      </SheetContent>
    </Sheet>
  );
}

/** The chat's sandbox: its status, a live preview of the app, and its files. */
function Workspace({
  chat,
  inSheet = false,
}: {
  chat: Chat;
  inSheet?: boolean;
}) {
  const status = STATUS[chat.sandboxStatus];
  const ready = chat.sandboxStatus === 'ready';
  return (
    <Tabs defaultValue="preview" className="flex min-h-0 flex-1 flex-col gap-0">
      <div
        className={cn(
          'flex h-12 shrink-0 items-center gap-3 border-b px-3',
          // Room for the sheet's close button.
          inSheet && 'pr-12',
        )}
      >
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
