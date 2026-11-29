import { MoreHorizontal, Pencil, Trash2 } from 'lucide-react';
import { useRef, useState } from 'react';
import { NavLink, useNavigate, useParams } from 'react-router';
import { toast } from 'sonner';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import type { Chat } from '@/lib/api';
import { useDeleteChat, useRenameChat } from '@/lib/chats';
import { cn } from '@/lib/utils';

const HARNESS_LABELS: Record<string, string> = {
  'claude-code': 'Claude Code',
};

/** One chat in the sidebar: open it, rename it inline, or delete it. */
export function ChatListItem({ chat }: { chat: Chat }) {
  const navigate = useNavigate();
  const { chatId } = useParams();
  const rename = useRenameChat();
  const remove = useDeleteChat();
  const [editing, setEditing] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  // Escape cancels the edit; the input's blur must then not save.
  const cancelEdit = useRef(false);

  const saveTitle = (value: string) => {
    setEditing(false);
    const title = value.trim();
    if (cancelEdit.current || !title || title === chat.title) {
      cancelEdit.current = false;
      return;
    }
    rename.mutate(
      { id: chat.id, title },
      { onError: (error) => toast.error(`Could not rename: ${error.message}`) },
    );
  };

  const deleteChat = () =>
    remove.mutate(chat.id, {
      onSuccess: () => {
        if (chatId === chat.id) navigate('/');
      },
      onError: (error) => toast.error(`Could not delete: ${error.message}`),
    });

  if (editing) {
    return (
      <li className="px-1 py-1">
        <Input
          autoFocus
          aria-label="Chat title"
          defaultValue={chat.title}
          onFocus={(event) => event.currentTarget.select()}
          onBlur={(event) => saveTitle(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') event.currentTarget.blur();
            if (event.key === 'Escape') {
              cancelEdit.current = true;
              event.currentTarget.blur();
            }
          }}
        />
      </li>
    );
  }

  return (
    <li className="group relative">
      <NavLink
        to={`/chats/${chat.id}`}
        onDoubleClick={() => setEditing(true)}
        className={({ isActive }) =>
          cn(
            'flex flex-col items-start gap-1 rounded-md px-2 py-2 pr-9 text-sm hover:bg-sidebar-accent',
            isActive && 'bg-sidebar-accent font-medium',
          )
        }
      >
        <span className="w-full truncate">{chat.title}</span>
        <Badge variant="outline" className="font-normal">
          {HARNESS_LABELS[chat.harness] ?? chat.harness}
        </Badge>
      </NavLink>

      {/* Non-modal so the rename input and the dialog get focus cleanly. */}
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="icon"
            aria-label={`Actions for ${chat.title}`}
            className="absolute top-1.5 right-1 size-7 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100"
          >
            <MoreHorizontal />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start">
          <DropdownMenuItem onSelect={() => setEditing(true)}>
            <Pencil />
            Rename
          </DropdownMenuItem>
          <DropdownMenuItem
            variant="destructive"
            onSelect={() => setConfirmingDelete(true)}
          >
            <Trash2 />
            Delete
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <AlertDialog open={confirmingDelete} onOpenChange={setConfirmingDelete}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete “{chat.title}”?</AlertDialogTitle>
            <AlertDialogDescription>
              This deletes the chat and its messages. It can’t be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={deleteChat}>
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </li>
  );
}
