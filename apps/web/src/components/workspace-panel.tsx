import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';

/** The chat's sandbox: live preview of the app, and its files. */
export function WorkspacePanel() {
  return (
    <aside className="hidden w-2/5 max-w-2xl min-w-80 flex-col border-l lg:flex">
      <Tabs defaultValue="preview" className="flex flex-1 flex-col gap-0">
        <div className="flex h-12 shrink-0 items-center border-b px-3">
          <TabsList>
            <TabsTrigger value="preview">Preview</TabsTrigger>
            <TabsTrigger value="files">Files</TabsTrigger>
          </TabsList>
        </div>
        <TabsContent
          value="preview"
          className="flex flex-1 items-center justify-center p-6 text-sm text-muted-foreground"
        >
          The live preview appears once the agent starts working.
        </TabsContent>
        <TabsContent
          value="files"
          className="flex flex-1 items-center justify-center p-6 text-sm text-muted-foreground"
        >
          The sandbox’s files appear here.
        </TabsContent>
      </Tabs>
    </aside>
  );
}
