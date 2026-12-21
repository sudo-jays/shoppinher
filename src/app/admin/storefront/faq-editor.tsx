"use client";

import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";

export function FaqEditor({
  initial,
}: {
  initial: { question: string; answer: string }[];
}) {
  const [rows, setRows] = useState(
    initial.length > 0 ? initial : [{ question: "", answer: "" }],
  );
  return (
    <div className="flex flex-col gap-2">
      {rows.map((row, index) => (
        <div key={index} className="grid gap-2 rounded-xl border border-border bg-background p-3 sm:grid-cols-[0.9fr_1.4fr_auto]">
          <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">
            Question {index + 1}
            <input
              name="faq_question"
              value={row.question}
              onChange={(event) =>
                setRows((current) =>
                  current.map((item, itemIndex) =>
                    itemIndex === index ? { ...item, question: event.target.value } : item,
                  ),
                )
              }
              placeholder="e.g. How do I pay?"
              className="h-10 rounded-lg border border-input bg-background px-2 text-sm text-foreground"
            />
          </label>
          <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">
            Answer
            <textarea
              name="faq_answer"
              value={row.answer}
              onChange={(event) =>
                setRows((current) =>
                  current.map((item, itemIndex) =>
                    itemIndex === index ? { ...item, answer: event.target.value } : item,
                  ),
                )
              }
              rows={2}
              placeholder="Plain-language answer"
              className="rounded-lg border border-input bg-background px-2 py-1.5 text-sm text-foreground"
            />
          </label>
          <div className="flex items-end">
            <button
              type="button"
              onClick={() => setRows((current) => current.filter((_, itemIndex) => itemIndex !== index))}
              className="inline-flex size-10 items-center justify-center rounded-lg border border-border text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
              aria-label={`Remove FAQ ${index + 1}`}
              disabled={rows.length === 1}
            >
              <Trash2 className="size-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      ))}
      <div>
        <button
          type="button"
          onClick={() => setRows((current) => [...current, { question: "", answer: "" }])}
          className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-border px-3 text-sm font-medium hover:bg-secondary"
        >
          <Plus className="size-4" aria-hidden="true" />
          Add FAQ row
        </button>
      </div>
    </div>
  );
}
