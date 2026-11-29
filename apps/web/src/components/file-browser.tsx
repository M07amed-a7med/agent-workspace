import {
  ArrowLeftIcon,
  ChevronRightIcon,
  FileIcon,
  FolderIcon,
  RefreshCwIcon,
} from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { CodeBlock, CodeBlockContent } from '@/components/ui/code-block';
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@/components/ui/collapsible';
import { Skeleton } from '@/components/ui/skeleton';
import type { FileEntry } from '@/lib/api';
import { useFileContent, useFiles } from '@/lib/chats';

type TreeNode = FileEntry & { name: string; children: TreeNode[] };

/**
 * The project in the chat's sandbox, read-only: a folder tree, and a file
 * opens in a viewer. It reloads after each turn; the button reloads now.
 */
export function FileBrowser({ chatId }: { chatId: string }) {
  const files = useFiles(chatId);
  const [openPath, setOpenPath] = useState<string>();

  if (openPath) {
    return (
      <FileViewer
        chatId={chatId}
        path={openPath}
        onBack={() => setOpenPath(undefined)}
      />
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex h-10 shrink-0 items-center justify-between border-b px-3">
        <span className="text-xs text-muted-foreground">/workspace/app</span>
        <Button
          variant="ghost"
          size="icon-sm"
          onClick={() => void files.refetch()}
          disabled={files.isFetching}
        >
          <RefreshCwIcon className={files.isFetching ? 'animate-spin' : ''} />
          <span className="sr-only">Reload files</span>
        </Button>
      </div>
      <div className="min-h-0 flex-1 overflow-auto p-2 text-sm">
        {files.isPending ? (
          <div className="flex flex-col gap-2 p-1">
            <Skeleton className="h-5 w-40" />
            <Skeleton className="h-5 w-32" />
            <Skeleton className="h-5 w-36" />
          </div>
        ) : files.isError ? (
          <p className="p-1 text-destructive">{files.error.message}</p>
        ) : (
          toTree(files.data).map((node) => (
            <TreeItem
              key={node.path}
              node={node}
              depth={0}
              onOpen={setOpenPath}
            />
          ))
        )}
      </div>
    </div>
  );
}

function TreeItem({
  node,
  depth,
  onOpen,
}: {
  node: TreeNode;
  depth: number;
  onOpen: (path: string) => void;
}) {
  const indent = { paddingLeft: `${depth * 0.75 + 0.25}rem` };
  if (node.type === 'directory') {
    return (
      <Collapsible defaultOpen={node.path === 'src'}>
        <CollapsibleTrigger
          className="group flex w-full items-center gap-1.5 rounded-md py-1 pr-2 text-left hover:bg-muted"
          style={indent}
        >
          <ChevronRightIcon className="size-3.5 shrink-0 text-muted-foreground transition-transform group-data-[state=open]:rotate-90" />
          <FolderIcon className="size-4 shrink-0 text-muted-foreground" />
          <span className="truncate">{node.name}</span>
        </CollapsibleTrigger>
        <CollapsibleContent>
          {node.children.map((child) => (
            <TreeItem
              key={child.path}
              node={child}
              depth={depth + 1}
              onOpen={onOpen}
            />
          ))}
        </CollapsibleContent>
      </Collapsible>
    );
  }
  return (
    <button
      type="button"
      // Symlinks and other special files aren't opened.
      disabled={node.type !== 'file'}
      onClick={() => onOpen(node.path)}
      className="flex w-full items-center gap-1.5 rounded-md py-1 pr-2 text-left hover:bg-muted disabled:opacity-60"
      style={{ paddingLeft: `${depth * 0.75 + 1.4}rem` }}
    >
      <FileIcon className="size-4 shrink-0 text-muted-foreground" />
      <span className="truncate">{node.name}</span>
    </button>
  );
}

function FileViewer({
  chatId,
  path,
  onBack,
}: {
  chatId: string;
  path: string;
  onBack: () => void;
}) {
  const file = useFileContent(chatId, path);
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex h-10 shrink-0 items-center gap-1 border-b px-1.5">
        <Button variant="ghost" size="icon-sm" onClick={onBack}>
          <ArrowLeftIcon />
          <span className="sr-only">Back to the files</span>
        </Button>
        <span className="truncate font-mono text-xs">{path}</span>
      </div>
      <div className="flex min-h-0 flex-1 flex-col p-2">
        {file.isPending ? (
          <Skeleton className="h-24 w-full" />
        ) : file.isError ? (
          <p className="p-1 text-sm text-destructive">{file.error.message}</p>
        ) : file.data.content === null ? (
          <p className="p-1 text-sm text-muted-foreground">
            {file.data.reason === 'binary'
              ? 'This is a binary file, so it isn’t shown.'
              : `This file is too big to show (${Math.round(file.data.size / 1024)} KB).`}
          </p>
        ) : (
          <CodeBlock size="sm" className="min-h-0 flex-1">
            <CodeBlockContent lineNumbers className="h-full">
              {file.data.content}
            </CodeBlockContent>
          </CodeBlock>
        )}
      </div>
    </div>
  );
}

/** Builds the folder tree from the flat list: folders first, then by name. */
function toTree(entries: FileEntry[]): TreeNode[] {
  const roots: TreeNode[] = [];
  const folders = new Map<string, TreeNode>();
  // Parents before children: sort by depth.
  const byDepth = [...entries].sort(
    (a, b) => a.path.split('/').length - b.path.split('/').length,
  );
  for (const entry of byDepth) {
    const slash = entry.path.lastIndexOf('/');
    const node: TreeNode = {
      ...entry,
      name: entry.path.slice(slash + 1),
      children: [],
    };
    if (entry.type === 'directory') folders.set(entry.path, node);
    const parent =
      slash === -1 ? roots : folders.get(entry.path.slice(0, slash))?.children;
    parent?.push(node);
  }
  const sort = (nodes: TreeNode[]) => {
    nodes.sort(
      (a, b) =>
        Number(b.type === 'directory') - Number(a.type === 'directory') ||
        a.name.localeCompare(b.name),
    );
    nodes.forEach((node) => sort(node.children));
    return nodes;
  };
  return sort(roots);
}
