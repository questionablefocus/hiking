import { useState } from "react";
import { Form, Link } from "react-router";

import { TextLink } from "~/components/TextLink";
import { signInPath, useAccount } from "~/lib/account";
import { type Collaborator, displayName, type PlanSharing } from "~/lib/plan-people";
import type { Viewer } from "~/lib/plan-viewer";

/** What a plan's page offers each person (PLAN A10b, A10c): edit, copy, share, leave or delete. Posted to the page. */

const PRIMARY_BUTTON_CLASS_NAME =
  "flex min-h-11 flex-1 items-center justify-center rounded-lg bg-accent-700 px-3 font-semibold text-white hover:bg-accent-800";
const SECONDARY_BUTTON_CLASS_NAME =
  "flex min-h-11 flex-1 items-center justify-center rounded-lg border border-stone-300 px-3 font-semibold text-stone-800 hover:bg-stone-100";
const DANGER_BUTTON_CLASS_NAME =
  "flex min-h-11 items-center justify-center rounded-lg border border-red-700 px-3 font-semibold text-red-700 hover:bg-red-50";

function CopyButton({ text, label, copiedLabel }: { text: string; label: string; copiedLabel: string }) {
  const [isCopied, setIsCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={() => navigator.clipboard.writeText(text).then(() => setIsCopied(true))}
      className={SECONDARY_BUTTON_CLASS_NAME}
    >
      {isCopied ? copiedLabel : label}
    </button>
  );
}

export function CopyLinkButton({ url }: { url: string }) {
  return <CopyButton text={url} label="Copy link" copiedLabel="Link copied" />;
}

/** "Save a copy to My plans": a plan of their own, made from this one, which opens for editing. */
function SaveACopy({ className }: { className: string }) {
  return (
    <Form method="post" className="flex flex-1">
      <input type="hidden" name="intent" value="save-copy" />
      <button type="submit" className={className}>
        Save a copy to My plans
      </button>
    </Form>
  );
}

/**
 * The main thing the person looking can do: its owner and collaborators edit it at its own link; anyone else saves a
 * copy of their own (signing in first, where signing in is on). Where signing in is off, nobody owns a plan, and "Edit
 * a copy" opens the planner from it, as before accounts.
 */
export function PlanAction({ viewer, planId, routeSlug }: { viewer: Viewer; planId: string; routeSlug: string }) {
  const account = useAccount();
  if (viewer === "owner" || viewer === "collaborator") {
    return (
      <Link to={`/plans/${planId}/edit`} className={PRIMARY_BUTTON_CLASS_NAME}>
        Edit plan
      </Link>
    );
  }
  if (viewer === "visitor") return <SaveACopy className={PRIMARY_BUTTON_CLASS_NAME} />;
  if (account.canSignIn) {
    return (
      <Link to={signInPath(`/plans/${planId}`)} reloadDocument className={PRIMARY_BUTTON_CLASS_NAME}>
        Sign in to save a copy
      </Link>
    );
  }
  return (
    <Link to={`/routes/${routeSlug}/plan?from=${planId}`} className={PRIMARY_BUTTON_CLASS_NAME}>
      Edit a copy
    </Link>
  );
}

/** A destructive change behind a confirmation tick: deleting a plan, or leaving one. */
function Confirmed({
  summary,
  intent,
  confirmation,
  button,
}: {
  summary: string;
  intent: string;
  confirmation: string;
  button: string;
}) {
  return (
    <details className="text-sm text-stone-700">
      <summary className="cursor-pointer font-semibold text-stone-800">{summary}</summary>
      <Form method="post" className="mt-2 space-y-2">
        <input type="hidden" name="intent" value={intent} />
        <label className="flex items-start gap-2">
          <input type="checkbox" name="confirm" value="yes" required className="mt-1" />
          {confirmation}
        </label>
        <button type="submit" className={DANGER_BUTTON_CLASS_NAME}>
          {button}
        </button>
      </Form>
    </details>
  );
}

function InviteLinkForm({ intent, label }: { intent: "invite-on" | "invite-off"; label: string }) {
  return (
    <Form method="post" className="flex flex-1">
      <input type="hidden" name="intent" value={intent} />
      <button type="submit" className={SECONDARY_BUTTON_CLASS_NAME}>
        {label}
      </button>
    </Form>
  );
}

function CollaboratorItem({ collaborator }: { collaborator: Collaborator }) {
  return (
    <li className="flex items-center justify-between gap-2 py-1">
      <span>{displayName(collaborator.name)}</span>
      <Form method="post">
        <input type="hidden" name="intent" value="remove" />
        <input type="hidden" name="person" value={collaborator.handle} />
        <button type="submit" className="font-semibold text-red-700 underline">
          {`Remove ${displayName(collaborator.name)}`}
        </button>
      </Form>
    </li>
  );
}

/**
 * The owner's sharing: an "invite to edit" link to copy and send however they like (whoever opens it, signed in, can
 * join), which they can turn off or replace, and the people on the plan, whom they can remove.
 */
function PlanSharingSection({
  planId,
  sharing,
  siteOrigin,
}: {
  planId: string;
  sharing: PlanSharing;
  siteOrigin: string;
}) {
  const inviteUrl = sharing.inviteToken && `${siteOrigin}/plans/${planId}/join/${sharing.inviteToken}`;
  return (
    <section aria-label="Invite people to edit" className="space-y-2 text-sm text-stone-700">
      <h3 className="font-semibold text-stone-900">Invite people to edit</h3>
      {inviteUrl ? (
        <>
          <p>
            Anyone you send this link to can sign in and edit the plan with you. Everyone on it sees each other&apos;s
            changes.
          </p>
          <input
            readOnly
            value={inviteUrl}
            aria-label="Invite link"
            onFocus={(event) => event.currentTarget.select()}
            className="w-full rounded-md border border-stone-300 px-2 py-1 text-stone-800"
          />
          <div className="flex flex-wrap gap-2">
            <CopyButton text={inviteUrl} label="Copy invite link" copiedLabel="Invite link copied" />
            <InviteLinkForm intent="invite-on" label="Make a new link" />
            <InviteLinkForm intent="invite-off" label="Turn the link off" />
          </div>
          <p className="text-xs text-stone-600">
            A new link, or turning it off, stops the old one working. People already on the plan stay on it.
          </p>
        </>
      ) : (
        <>
          <p>
            Make a link to send to people you&apos;d like to plan with. Anyone who opens it can sign in and edit the
            plan with you.
          </p>
          <div className="flex">
            <InviteLinkForm intent="invite-on" label="Make an invite link" />
          </div>
        </>
      )}
      {sharing.collaborators.length > 0 && (
        <>
          <h4 className="font-semibold text-stone-900">People on this plan</h4>
          <ul aria-label="People on this plan" className="divide-y divide-stone-200">
            {sharing.collaborators.map((collaborator) => (
              <CollaboratorItem key={collaborator.handle} collaborator={collaborator} />
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

/** The owner's own plan: in their My plans, theirs to share, and theirs to delete. */
export function OwnPlan({ planId, sharing, siteOrigin }: { planId: string; sharing: PlanSharing; siteOrigin: string }) {
  return (
    <div className="space-y-4 print:hidden">
      <p className="text-sm text-stone-700">
        In <TextLink href="/my-plans">My plans</TextLink>
      </p>
      <PlanSharingSection planId={planId} sharing={sharing} siteOrigin={siteOrigin} />
      <Confirmed
        summary="Delete this plan"
        intent="delete"
        confirmation="Yes, delete it. Its link will stop working for everyone."
        button="Delete plan"
      />
    </div>
  );
}

/** A plan shared with the person looking: theirs to copy, or to leave. */
export function SharedPlan() {
  return (
    <div className="space-y-3 print:hidden">
      <p className="text-sm text-stone-700">
        In <TextLink href="/my-plans">My plans</TextLink>, under Shared with me
      </p>
      <div className="flex">
        <SaveACopy className={SECONDARY_BUTTON_CLASS_NAME} />
      </div>
      <Confirmed
        summary="Leave this plan"
        intent="leave"
        confirmation="Yes, leave it. You'll need a new invite to edit it again."
        button="Leave plan"
      />
    </div>
  );
}
