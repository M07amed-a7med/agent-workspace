import { Outlet } from 'react-router';
import { ChatSidebar } from '@/components/chat-sidebar';

/** Sidebar on the left; the routed page (home or a chat) fills the rest. */
export function AppLayout() {
  return (
    <div className="flex h-svh overflow-hidden">
      <ChatSidebar />
      <main className="flex min-w-0 flex-1">
        <Outlet />
      </main>
    </div>
  );
}
