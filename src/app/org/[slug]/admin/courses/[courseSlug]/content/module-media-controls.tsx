"use client";

import { useActionState } from "react";

type ModuleMediaAction = () => Promise<{ message: string; error?: boolean }>;

export function ModuleMediaButton({ action, label }: { action: ModuleMediaAction; label: string }) {
  const [state, dispatch, pending] = useActionState(action, { message: "" });
  return (
    <form action={dispatch} className="space-y-2">
      <button type="submit" disabled={pending} className="rounded-md bg-slate-900 px-3 py-2 text-sm font-medium text-white disabled:opacity-50">
        {pending ? "Working..." : label}
      </button>
      {state.message && <p role={state.error ? "alert" : "status"} className="text-sm">{state.message}</p>}
    </form>
  );
}
