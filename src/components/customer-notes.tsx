import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { shortDateTime } from "@/lib/housefile/format";
import { answerProposalNote, confirmProposalNote } from "@/lib/housefile/server";
import type { CustomerNote } from "@/lib/housefile/note-followups";
import { cn } from "@/lib/utils";

function statusLabel(note: CustomerNote) {
  if (note.confirmed) return "Confirmed";
  if (note.answer) return "Answered, not confirmed";
  return "Open";
}

function NoteCard({
  proposalId,
  note,
  onChanged,
}: {
  proposalId: string;
  note: CustomerNote;
  onChanged: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(note.answer ?? "");
  const answer = useMutation({
    mutationFn: () =>
      answerProposalNote({
        data: { proposalId, kind: note.kind, noteId: note.id, answer: draft.trim() },
      }),
    onSuccess: (r) => {
      setEditing(false);
      toast.success(r.emailed ? "Answer saved and emailed to the customer" : "Answer saved");
      onChanged();
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Could not save the answer"),
  });
  const confirm = useMutation({
    mutationFn: () => confirmProposalNote({ data: { proposalId, kind: note.kind, noteId: note.id } }),
    onSuccess: () => {
      toast.success("Note confirmed");
      onChanged();
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Could not confirm the note"),
  });
  const showForm = !note.confirmed && (editing || !note.answer);
  const title =
    note.kind === "line"
      ? `Change request on ${note.lineName}${note.included === false ? " (line not included)" : ""}`
      : `Message from ${note.author}`;

  return (
    <li
      className={cn(
        "space-y-2 rounded-lg border border-border p-3",
        !note.confirmed && "bg-warning/10",
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs font-semibold tracking-wide uppercase text-muted-foreground">
          {title}
          {note.createdAt ? ` · ${shortDateTime(note.createdAt)}` : ""}
        </p>
        <span
          className={cn(
            "rounded-full px-2 py-0.5 text-xs font-medium",
            note.confirmed ? "bg-muted text-muted-foreground" : "bg-warning/20 text-warning",
          )}
        >
          {statusLabel(note)}
        </span>
      </div>
      <p className="whitespace-pre-wrap text-sm">{note.body}</p>
      {note.answer ? (
        <div className="rounded-md bg-muted/60 px-3 py-2">
          <p className="text-xs font-semibold tracking-wide uppercase text-muted-foreground">
            Answer{note.answeredAt ? ` · ${shortDateTime(note.answeredAt)}` : ""}
          </p>
          <p className="whitespace-pre-wrap text-sm">{note.answer}</p>
        </div>
      ) : null}
      {note.confirmed && note.confirmedAt ? (
        <p className="text-xs text-muted-foreground">Confirmed {shortDateTime(note.confirmedAt)}</p>
      ) : null}
      {showForm ? (
        <div className="space-y-2">
          <Textarea
            aria-label={`Answer to ${title}`}
            rows={2}
            value={draft}
            maxLength={4000}
            placeholder="Write the answer to this note"
            onChange={(e) => setDraft(e.target.value)}
          />
          <p className="text-xs text-muted-foreground">Saving the answer emails it to the customer.</p>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              size="sm"
              disabled={answer.isPending || !draft.trim()}
              onClick={() => answer.mutate()}
            >
              {answer.isPending ? "Saving…" : "Save answer"}
            </Button>
            {editing ? (
              <Button type="button" size="sm" variant="ghost" onClick={() => setEditing(false)}>
                Cancel
              </Button>
            ) : null}
          </div>
        </div>
      ) : null}
      {!note.confirmed && !showForm ? (
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            size="sm"
            disabled={confirm.isPending}
            onClick={() => confirm.mutate()}
          >
            {confirm.isPending ? "Confirming…" : "Confirm note"}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => {
              setDraft(note.answer ?? "");
              setEditing(true);
            }}
          >
            Edit answer
          </Button>
        </div>
      ) : null}
    </li>
  );
}

/**
 * Customer notes with the shop's answer and confirmation. Used on the shop's
 * proposal page and on the work order. Open notes never block the work order.
 */
export function CustomerNotesPanel({
  proposalId,
  notes,
  onChanged,
  heading = "Customer notes",
  hint,
}: {
  proposalId: string;
  notes: CustomerNote[] | undefined;
  onChanged: () => void;
  heading?: string;
  hint?: string;
}) {
  if (!notes || notes.length === 0) return null;
  const open = notes.filter((n) => !n.confirmed).length;
  return (
    <section className="space-y-3 rounded-xl bg-card p-4 shadow-[var(--shadow-border)]">
      <div>
        <h3 className="text-sm font-semibold">
          {heading}
          {open ? ` · ${open} open` : ""}
        </h3>
        {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
      </div>
      <ul className="space-y-3">
        {notes.map((note) => (
          <NoteCard key={`${note.kind}-${note.id}`} proposalId={proposalId} note={note} onChanged={onChanged} />
        ))}
      </ul>
    </section>
  );
}
