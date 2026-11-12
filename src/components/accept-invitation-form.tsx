"use client";

import { useActionState } from "react";
import { acceptTeamInvitation, type TeamFormState } from "@/app/team/actions";

const initialState: TeamFormState = {};

export function AcceptInvitationForm({ token }: { token: string }) {
  const [state, formAction, pending] = useActionState(acceptTeamInvitation, initialState);
  return (
    <form action={formAction}>
      <input name="token" type="hidden" value={token} />
      <button className="button button-primary" disabled={pending} type="submit">
        {pending ? "جارٍ قبول الدعوة…" : "قبول الدعوة والانضمام"}
      </button>
      {state.error && <p className="assistant-error" role="alert">{state.error}</p>}
    </form>
  );
}
