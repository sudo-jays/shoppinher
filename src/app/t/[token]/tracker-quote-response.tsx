"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Check, CircleAlert, Loader2, MessageSquare, X } from "lucide-react";

import { formatPeso } from "@/lib/domain/costing";
import { respondQuoteAction, type QuoteResponseState } from "@/lib/quotes/actions";

export function TrackerQuoteResponse({
  token,
  quoteVersion,
  total,
}: {
  token: string;
  quoteVersion: number;
  total: number;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [mode, setMode] = useState<"changes" | "decline" | null>(null);
  const [note, setNote] = useState("");
  const [state, setState] = useState<QuoteResponseState | null>(null);

  function submit(action: "accept" | "request_changes" | "decline", responseNote: string) {
    setState(null);
    startTransition(async () => {
      const formData = new FormData();
      formData.set("token", token);
      formData.set("action", action);
      formData.set("note", responseNote);
      const result = await respondQuoteAction(null, formData);
      setState(result);
      if (result.ok) {
        setMode(null);
        setNote("");
        router.refresh();
      }
    });
  }

  if (state?.ok) {
    return (
      <div className="flex flex-col gap-2 rounded-xl border border-success/40 bg-success/10 p-4">
        <p className="flex items-center gap-2 font-semibold text-success">
          <Check className="size-5" aria-hidden="true" />
          Response saved
        </p>
        <p className="text-sm text-muted-foreground">{state.message}</p>
      </div>
    );
  }

  return (
    <div className="mt-4 flex flex-col gap-3">
      {state?.error ? (
        <p
          role="alert"
          className="flex items-start gap-2 rounded-xl border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive"
        >
          <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          {state.error}
        </p>
      ) : null}

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={pending}
          onClick={() => submit("accept", "")}
          className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-primary-hover disabled:opacity-60"
        >
          {pending ? (
            <Loader2 className="size-4 animate-spin" aria-hidden="true" />
          ) : (
            <Check className="size-4" aria-hidden="true" />
          )}
          Accept quote v{quoteVersion} ({formatPeso(total)})
        </button>
        <button
          type="button"
          disabled={pending}
          onClick={() => setMode(mode === "changes" ? null : "changes")}
          className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border border-border bg-background px-4 text-sm font-semibold hover:bg-secondary disabled:opacity-60"
        >
          <MessageSquare className="size-4" aria-hidden="true" />
          Request changes
        </button>
        <button
          type="button"
          disabled={pending}
          onClick={() => setMode(mode === "decline" ? null : "decline")}
          className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border border-destructive/40 bg-destructive/5 px-4 text-sm font-semibold text-destructive hover:bg-destructive/10 disabled:opacity-60"
        >
          <X className="size-4" aria-hidden="true" />
          Decline
        </button>
      </div>

      {mode === "changes" ? (
        <div className="flex flex-col gap-2 rounded-xl border border-border bg-background p-3">
          <label className="flex flex-col gap-1 text-sm font-semibold">
            What would you like changed?
            <textarea
              value={note}
              onChange={(event) => setNote(event.target.value)}
              rows={3}
              maxLength={1000}
              placeholder="e.g. Please use pink roses and add more greenery."
              className="rounded-xl border border-input bg-background px-3 py-2 text-base font-normal outline-none focus:ring-2 focus:ring-ring sm:text-sm"
            />
          </label>
          <button
            type="button"
            disabled={pending || !note.trim()}
            onClick={() => submit("request_changes", note)}
            className="inline-flex min-h-11 items-center justify-center rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground disabled:opacity-60"
          >
            {pending ? "Sending…" : "Send change request"}
          </button>
          <p className="text-xs text-muted-foreground">
            Our team will review your request and send an updated quote on this page.
          </p>
        </div>
      ) : null}

      {mode === "decline" ? (
        <div className="flex flex-col gap-2 rounded-xl border border-destructive/30 bg-destructive/5 p-3">
          <label className="flex flex-col gap-1 text-sm font-semibold">
            Reason for declining (optional)
            <textarea
              value={note}
              onChange={(event) => setNote(event.target.value)}
              rows={2}
              maxLength={1000}
              className="rounded-xl border border-input bg-background px-3 py-2 text-base font-normal outline-none focus:ring-2 focus:ring-ring sm:text-sm"
            />
          </label>
          <button
            type="button"
            disabled={pending}
            onClick={() => submit("decline", note)}
            className="inline-flex min-h-11 items-center justify-center rounded-xl bg-destructive px-4 text-sm font-semibold text-white disabled:opacity-60"
          >
            {pending ? "Submitting…" : "Decline quote and cancel order"}
          </button>
        </div>
      ) : null}
    </div>
  );
}
