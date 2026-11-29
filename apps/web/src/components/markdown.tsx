import { Streamdown } from 'streamdown';

/**
 * Renders an agent reply. Streamdown is built for streaming: it formats
 * incomplete markdown (an open code fence, half a list) while it arrives.
 */
export function Markdown({
  children,
  streaming = false,
}: {
  children: string;
  streaming?: boolean;
}) {
  return (
    <Streamdown isAnimating={streaming} className="text-sm leading-relaxed">
      {children}
    </Streamdown>
  );
}
