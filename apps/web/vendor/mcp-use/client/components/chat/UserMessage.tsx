// Modified for the combined Inspector: show sent script filenames.
import { useMemo } from "react";
import { FileText } from "lucide-react";
import { ChatMessage } from "@/client/components/ui/chat-message";
import { MessageMetaActions } from "./MessageMetaActions";
import type { Message, MessageAttachment } from "./types";

interface UserMessageProps {
  content: string;
  timestamp?: Date | number;
  attachments?: MessageAttachment[];
  scriptFiles?: Message["scriptFiles"];
  inputTokens?: number;
}

function attachmentToFile(attachment: MessageAttachment): File {
  const binary = atob(attachment.data);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new File([bytes], attachment.name || "attachment", {
    type: attachment.mimeType,
  });
}

export function UserMessage({
  content,
  timestamp,
  attachments,
  scriptFiles,
  inputTokens,
}: UserMessageProps) {
  const files = useMemo(
    () => attachments?.map(attachmentToFile),
    [attachments]
  );

  if (
    (!content || content.length === 0) &&
    !attachments?.length && !scriptFiles?.length
  ) {
    return null;
  }

  return (
    <div data-testid="chat-message-user" className="flex flex-col items-end">
      {!!scriptFiles?.length && (
        <ul aria-label="Sent scripts" className="mb-1 flex max-w-full flex-wrap justify-end gap-1.5">
          {scriptFiles.map(({ name }) => (
            <li key={name} className="flex min-w-0 max-w-full items-center gap-1.5 rounded-md border px-2 py-1 text-sm">
              <FileText className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              <span className="truncate" title={name}>{name}</span>
            </li>
          ))}
        </ul>
      )}
      <ChatMessage
        from="user"
        files={files}
        time={timestamp ? new Date(timestamp).toLocaleTimeString() : undefined}
        actions={
          content || inputTokens != null ? (
            <MessageMetaActions
              variant="user"
              copyText={content || undefined}
              inputTokens={inputTokens}
            />
          ) : undefined
        }
        data-testid="chat-message-content"
      >
        {content && content.length > 0 ? content : undefined}
      </ChatMessage>
    </div>
  );
}
