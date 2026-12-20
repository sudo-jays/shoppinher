"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/db/client";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type Phase = "checking" | "ready" | "error";

export function AcceptInviteForm() {
  const router = useRouter();
  const [phase, setPhase] = useState<Phase>("checking");
  const [error, setError] = useState<string>();
  const [pending, setPending] = useState(false);

  useEffect(() => {
    let cancelled = false;

    async function initializeSession() {
      const supabase = createClient({ detectSessionInUrl: false });
      try {
        const url = new URL(window.location.href);
        const errorDescription = url.searchParams.get("error_description");
        if (errorDescription) throw new Error(errorDescription);

        const hash = new URLSearchParams(window.location.hash.slice(1));
        const accessToken = hash.get("access_token");
        const refreshToken = hash.get("refresh_token");

        if (accessToken && refreshToken) {
          const { error: sessionError } = await supabase.auth.setSession({
            access_token: accessToken,
            refresh_token: refreshToken,
          });
          if (sessionError) throw sessionError;
          window.history.replaceState(null, "", url.pathname);
        } else if (url.searchParams.has("code")) {
          const { error: exchangeError } = await supabase.auth.exchangeCodeForSession(
            url.searchParams.get("code") ?? "",
          );
          if (exchangeError) throw exchangeError;
          window.history.replaceState(null, "", url.pathname);
        } else if (url.searchParams.has("token_hash")) {
          const { error: verifyError } = await supabase.auth.verifyOtp({
            token_hash: url.searchParams.get("token_hash") ?? "",
            type: "invite",
          });
          if (verifyError) throw verifyError;
          window.history.replaceState(null, "", url.pathname);
        }

        const { data, error: getSessionError } = await supabase.auth.getSession();
        if (getSessionError) throw getSessionError;
        if (!data.session) {
          if (!cancelled) {
            setPhase("error");
            setError(
              "This invite link is invalid or has expired. Ask the owner to send a new invite.",
            );
          }
          return;
        }
        if (!cancelled) setPhase("ready");
      } catch (err) {
        if (!cancelled) {
          setPhase("error");
          setError(
            err instanceof Error
              ? err.message
              : "This invite link could not be verified. Ask the owner for a new invite.",
          );
        }
      }
    }

    void initializeSession();
    return () => {
      cancelled = true;
    };
  }, []);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(undefined);
    const formData = new FormData(event.currentTarget);
    const password = String(formData.get("password") ?? "");
    const confirm = String(formData.get("confirm") ?? "");

    if (password.length < 8) {
      setError("Use at least 8 characters.");
      return;
    }
    if (password !== confirm) {
      setError("Passwords do not match.");
      return;
    }

    setPending(true);
    const supabase = createClient({ detectSessionInUrl: false });
    const { error: updateError } = await supabase.auth.updateUser({ password });
    setPending(false);
    if (updateError) {
      setError(updateError.message);
      return;
    }
    router.push("/select-branch");
    router.refresh();
  }

  if (phase === "checking") {
    return <p className="text-center text-sm text-muted-foreground">Checking your invite…</p>;
  }

  if (phase === "error") {
    return (
      <Card>
        <CardContent className="space-y-3 text-center">
          <p role="alert" className="text-sm text-destructive">
            {error ?? "This invite link could not be verified."}
          </p>
          <p className="text-sm text-muted-foreground">
            You can close this page and ask the owner to invite you again.
          </p>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardContent>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="password">New password</Label>
            <Input
              id="password"
              name="password"
              type="password"
              autoComplete="new-password"
              minLength={8}
              required
              className="h-11 text-base"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="confirm">Confirm password</Label>
            <Input
              id="confirm"
              name="confirm"
              type="password"
              autoComplete="new-password"
              minLength={8}
              required
              className="h-11 text-base"
            />
          </div>
          {error ? (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          ) : null}
          <Button type="submit" disabled={pending} className="h-11 w-full text-base">
            {pending ? "Saving…" : "Save password"}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
