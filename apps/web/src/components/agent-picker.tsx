import { toast } from 'sonner';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import type { Chat } from '@/lib/api';
import { useCatalog, useChangeAgent } from '@/lib/chats';

/**
 * The chat's coding agent and model, from GET /api/catalog. The model can
 * change at any time. The agent only before the first message, as the agent's
 * session can't move to another agent (the API checks this too).
 */
export function AgentPicker({
  chat,
  started,
}: {
  chat: Chat;
  started: boolean;
}) {
  const catalog = useCatalog();
  const changeAgent = useChangeAgent();
  const harness = catalog.data?.find((entry) => entry.id === chat.harness);
  const model = harness?.models.find((entry) => entry.id === chat.model);

  // Each option is "harness:model"; model ids may contain "/" but not ":".
  const change = (value: string) => {
    const split = value.indexOf(':');
    changeAgent.mutate(
      {
        id: chat.id,
        harness: value.slice(0, split),
        model: value.slice(split + 1),
      },
      { onError: (error) => toast.error(error.message) },
    );
  };

  return (
    <Select
      value={`${chat.harness}:${chat.model}`}
      onValueChange={change}
      disabled={!catalog.data || changeAgent.isPending}
    >
      <SelectTrigger size="sm" aria-label="Agent and model">
        <SelectValue>
          {harness && model ? `${harness.label} · ${model.label}` : chat.model}
        </SelectValue>
      </SelectTrigger>
      <SelectContent>
        {catalog.data?.map((entry) => (
          <SelectGroup key={entry.id}>
            <SelectLabel>
              {entry.label}
              {started && entry.id !== chat.harness && ' (new chats only)'}
            </SelectLabel>
            {entry.models.map((option) => (
              <SelectItem
                key={option.id}
                value={`${entry.id}:${option.id}`}
                disabled={started && entry.id !== chat.harness}
              >
                {option.label}
              </SelectItem>
            ))}
          </SelectGroup>
        ))}
      </SelectContent>
    </Select>
  );
}
