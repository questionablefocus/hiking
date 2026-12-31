import { useEffect, useRef, useState } from "react";
import { Form, Link } from "react-router";

import {
  DANGER_BUTTON_CLASS_NAME,
  DANGER_LINK_BUTTON_CLASS_NAME,
  PRIMARY_BUTTON_CLASS_NAME,
  SECONDARY_BUTTON_CLASS_NAME,
} from "~/components/button-styles";
import { Fold, FoldGroup } from "~/components/Fold";
import { SubmitButton } from "~/components/SubmitButton";
import { TextLink } from "~/components/TextLink";
import { signInPath, useAccount } from "~/lib/account";
import { type Collaborator, displayName, type PlanSharing } from "~/lib/plan-people";
import type { Viewer } from "~/lib/plan-viewer";

const NOTE_CLASS_NAME = "text-sm text-stone-600";

/** What a plan's page offers each person (PLAN A10b, A10c): edit, copy, share, leave or delete. Posted to the page. */

const COPIED_RESET_MS = 2500;

function CopyButton({ text, label, copiedLabel }: { text: string; label: string; copiedLabel: string }) {
  const [copiedText, setCopiedText] = useState<string | null>(null);
  const resetTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(resetTimerRef.current), []);

  function copy() {
    const clipboard = navigator.clipboard;
    if (!clipboard?.writeText) return;
    clipboard
      .writeText(text)
      .then(() => {
        setCopiedText(text);
        clearTimeout(resetTimerRef.current);
        resetTimerRef.current = setTimeout(() => setCopiedText(null), COPIED_RESET_MS);
      })
      .catch(() => {});
  }

  return (
    <button type="button" onClick={copy} className={`${SECONDARY_BUTTON_CLASS_NAME} flex-1`}>
      {copiedText === text ? copiedLabel : label}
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
      <SubmitButton className={`${className} flex-1`}>Save a copy to My plans</SubmitButton>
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
      <Link to={`/plans/${planId}/edit`} className={`${PRIMARY_BUTTON_CLASS_NAME} flex-1`}>
        Edit plan
      </Link>
    );
  }
  if (viewer === "visitor") return <SaveACopy className={PRIMARY_BUTTON_CLASS_NAME} />;
  if (account.canSignIn) {
    return (
      <Link to={signInPath(`/plans/${planId}`)} reloadDocument className={`${PRIMARY_BUTTON_CLASS_NAME} flex-1`}>
        Sign in to save a copy
      </Link>
    );
  }
  return (
    <Link to={`/routes/${routeSlug}/plan?from=${planId}`} className={`${PRIMARY_BUTTON_CLASS_NAME} flex-1`}>
      Edit a copy
    </Link>
  );
}

/** A destructive change behind a confirmation tick, folded away: deleting a plan, or leaving one. */
function Confirmed({
  title,
  intent,
  confirmation,
  button,
}: {
  title: string;
  intent: string;
  confirmation: string;
  button: string;
}) {
  return (
    <Fold title={title}>
      <Form method="post" className="space-y-2 text-sm text-stone-700">
        <input type="hidden" name="intent" value={intent} />
        <label className="flex items-start gap-2">
          <input type="checkbox" name="confirm" value="yes" required className="mt-1" />
          {confirmation}
        </label>
        <SubmitButton className={DANGER_BUTTON_CLASS_NAME}>{button}</SubmitButton>
      </Form>
    </Fold>
  );
}

function InviteLinkForm({ intent, label }: { intent: "invite-on" | "invite-off"; label: string }) {
  return (
    <Form method="post" className="flex flex-1">
      <input type="hidden" name="intent" value={intent} />
      <SubmitButton className={`${SECONDARY_BUTTON_CLASS_NAME} flex-1`}>{label}</SubmitButton>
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
        <input type="hidden" name="joined" value={collaborator.joinedAt} />
        <SubmitButton className={DANGER_LINK_BUTTON_CLASS_NAME}>
          {`Remove ${displayName(collaborator.name)}`}
        </SubmitButton>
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
    <section aria-label="Invite people to edit">
      <Fold title="Invite people to edit" detail={sharingDetail(sharing)}>
        <div className="space-y-2 text-sm text-stone-700">
          {inviteUrl ? (
            <>
              <p>
                Anyone you send this link to can sign in and edit the plan with you. Everyone on it sees each
                other&apos;s changes.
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
                Removing someone makes a new link too, so they can't use the old one to join again.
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
        </div>
      </Fold>
    </section>
  );
}

/** Who else is on the plan, and whether its invite link works, as the invite fold says while closed. */
function sharingDetail({ collaborators, inviteToken }: PlanSharing): string {
  const count = collaborators.length;
  const people = count === 0 ? "No one else yet" : `${count} ${count === 1 ? "other person" : "other people"}`;
  return inviteToken ? `${people} · invite link on` : people;
}

/** The owner's own plan: theirs to share. */
export function OwnPlan({ planId, sharing, siteOrigin }: { planId: string; sharing: PlanSharing; siteOrigin: string }) {
  return (
    <FoldGroup>
      <PlanSharingSection planId={planId} sharing={sharing} siteOrigin={siteOrigin} />
    </FoldGroup>
  );
}

/** The owner's way to delete their plan, folded away at the end of its page. */
export function DeletePlan() {
  return (
    <Confirmed
      title="Delete this plan"
      intent="delete"
      confirmation="Yes, delete it. Its link will stop working for everyone."
      button="Delete plan"
    />
  );
}

/** A plan shared with the person looking: theirs to copy. */
export function SharedPlan() {
  return (
    <div className="flex print:hidden">
      <SaveACopy className={SECONDARY_BUTTON_CLASS_NAME} />
    </div>
  );
}

/**
 * Who can see a saved plan, and where the person looking keeps it: in their My plans, if it's theirs or shared with
 * them. Where signing in is off, also that it can't be changed.
 */
export function WhoCanSeeIt({ viewer }: { viewer: Viewer }) {
  const { canSignIn } = useAccount();
  const whoCanSee = "Anyone with the link can see this plan.";
  if (!canSignIn)
    return <p className={NOTE_CLASS_NAME}>{`${whoCanSee} It can't be changed: editing it saves a new copy.`}</p>;
  if (viewer !== "owner" && viewer !== "collaborator") return <p className={NOTE_CLASS_NAME}>{whoCanSee}</p>;
  return (
    <p className={NOTE_CLASS_NAME}>
      {`${whoCanSee} In `}
      <TextLink href="/my-plans">My plans</TextLink>
      {viewer === "collaborator" ? ", under Shared with me." : "."}
    </p>
  );
}

/** A collaborator's way to leave a plan, folded away at the end of its page. */
export function LeavePlan() {
  return (
    <Confirmed
      title="Leave this plan"
      intent="leave"
      confirmation="Yes, leave it. To edit it again, you'll need an invite link from its owner."
      button="Leave plan"
    />
  );
}
