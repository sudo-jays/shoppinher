import { CopyButton } from "@/components/order/copy-button";
import { cn } from "@/lib/utils";

/** Compact tracking code label for order cards and quick views. */
export function TrackingCodeInline({
  code,
  label = "Tracking code",
  className,
}: {
  code: string;
  label?: string;
  className?: string;
}) {
  return (
    <span className={cn("inline-flex flex-wrap items-center gap-1.5 text-xs", className)}>
      <span className="text-muted-foreground">{label}</span>
      <span className="rounded-md bg-secondary px-1.5 py-0.5 font-mono text-[11px] font-semibold tracking-wide text-brand-plum-strong">
        {code}
      </span>
    </span>
  );
}

/**
 * Customer tracking code + link (+ optional pickup QR). Shared by the public
 * tracker and staff order view so every surface shows the usable code, not
 * only a URL/QR.
 */
export function TrackingCodePanel({
  code,
  url,
  qrSvg,
  compact = false,
  title = "Your tracking code",
  description = "Use this code under Find my orders → Tracking code, or keep the tracking link.",
}: {
  code: string;
  url: string;
  qrSvg?: string;
  compact?: boolean;
  title?: string;
  description?: string;
}) {
  if (compact) {
    return (
      <div className="min-w-0 rounded-xl border border-border bg-background p-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              {title}
            </p>
            <p className="mt-1 select-all break-all font-mono text-lg font-bold tracking-wider text-brand-plum-strong">
              {code}
            </p>
            <p className="mt-1 break-all font-mono text-[11px] text-muted-foreground">{url}</p>
            <p className="mt-1 text-xs text-muted-foreground">{description}</p>
          </div>
          <div className="flex shrink-0 flex-wrap gap-2">
            <CopyButton text={code} label="Copy code" />
            <CopyButton text={url} label="Copy link" />
          </div>
        </div>
      </div>
    );
  }

  return (
    <section className="rounded-2xl border border-border bg-card p-4 text-center shadow-sm sm:p-5">
      <h2 className="text-base font-semibold">{title}</h2>
      <p className="mt-1 text-xs text-muted-foreground">{description}</p>
      <p className="mt-3 select-all break-all font-mono text-2xl font-bold tracking-[0.16em] text-brand-plum-strong">
        {code}
      </p>
      <div className="mt-3 flex flex-wrap justify-center gap-2">
        <CopyButton text={code} label="Copy tracking code" />
        <CopyButton text={url} label="Copy tracking link" />
      </div>
      {qrSvg ? (
        <>
          <div
            className="mx-auto mt-4 w-40 rounded-xl border border-border bg-white p-2 [&_svg]:size-full"
            dangerouslySetInnerHTML={{ __html: qrSvg }}
          />
          <p className="mt-2 text-xs font-medium text-foreground">Show this QR at pickup</p>
        </>
      ) : null}
      <p className="mt-2 break-all font-mono text-[11px] text-muted-foreground">{url}</p>
    </section>
  );
}
