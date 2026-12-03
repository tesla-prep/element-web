/*
Copyright 2026 CIRQLE.

SPDX-License-Identifier: AGPL-3.0-only
*/

// «Invite to group via link» and, in a community's group, «Invite to community
// via link» (VLA-1722), as WhatsApp has them: the link, Copy link, Share link,
// its QR code and, where our number is an admin, Reset link. The relay bot
// (POST /_matrix/client/unstable/com.cirqle/invite_link) asks WhatsApp for the
// link through one of our numbers in the group, an admin when there is one; its
// refusals come in English and are shown as they are. A community is the space
// room its groups name as their parent.

import React, {
    createRef,
    type JSX,
    type Ref,
    useCallback,
    useEffect,
    useImperativeHandle,
    useRef,
    useState,
} from "react";
import { EventType, type MatrixClient, Method, type Room } from "matrix-js-sdk/src/matrix";
import { logger } from "matrix-js-sdk/src/logger";

import Modal from "../Modal";
import BaseDialog from "../components/views/dialogs/BaseDialog";
import QuestionDialog from "../components/views/dialogs/QuestionDialog";
import QRCode from "../components/views/elements/QRCode";
import Spinner from "../components/views/elements/Spinner";
import { copyPlaintext } from "../utils/strings";
import { chatKind, type Inbox, networkOf, stripNetworkSuffix } from "./CirqleInboxes";
import { ADMIN_LEVEL, reasonOf } from "./CirqleGroupAdmin";

/** The relay bot waits up to 90 s for WhatsApp. */
const INVITE_LINK_TIMEOUT_MS = 120 * 1000;

/** WhatsApp groups have invite links; channels and Telegram groups don't here. */
export function canInviteViaLink(room: Room): boolean {
    return networkOf(room) === "whatsapp" && chatKind(room) === "group";
}

/** The WhatsApp community a group belongs to: the bridge's space room it names as its parent. */
export function communityOf(client: MatrixClient, room: Room): Room | undefined {
    for (const parent of room.currentState.getStateEvents(EventType.SpaceParent)) {
        const space = client.getRoom(parent.getStateKey());
        if (space?.isSpaceRoom() && networkOf(space) === "whatsapp") return space;
    }
    return undefined;
}

/** Whether one of our connected numbers is an admin of the group or community, which Reset link needs. */
export function weAreAdmin(room: Room, inboxes: Inbox[]): boolean {
    return inboxes.some(
        (inbox) =>
            inbox.connected &&
            !!inbox.accountUserId &&
            (room.getMember(inbox.accountUserId)?.powerLevel ?? 0) >= ADMIN_LEVEL,
    );
}

export async function fetchInviteLink(client: MatrixClient, room: Room, reset: boolean): Promise<string> {
    const { link } = await client.http.authedRequest<{ link: string }>(
        Method.Post,
        "/com.cirqle/invite_link",
        undefined,
        { room_id: room.roomId, reset },
        { prefix: "/_matrix/client/unstable", localTimeoutMs: INVITE_LINK_TIMEOUT_MS },
    );
    return link;
}

export function openInviteLink(client: MatrixClient, room: Room, community: boolean, canReset: boolean): void {
    const cancelReset = createRef<() => boolean>();
    Modal.createDialog(
        CirqleInviteLinkDialog,
        { client, room, community, canReset, cancelReset },
        undefined,
        false,
        false,
        {
            onBeforeClose: async (reason) => reason !== "backgroundClick" || !cancelReset.current?.(),
        },
    );
}

interface Props {
    client: MatrixClient;
    room: Room;
    community: boolean;
    canReset: boolean;
    cancelReset?: Ref<() => boolean>;
    onFinished: () => void;
}

export function CirqleInviteLinkDialog(props: Props): JSX.Element {
    const { client, room, community, canReset, cancelReset, onFinished } = props;
    const { link, error, load } = useInviteLink(client, room);
    const [confirmingReset, setConfirmingReset] = useState(false);
    useImperativeHandle(
        cancelReset,
        () => () => {
            if (confirmingReset) setConfirmingReset(false);
            return confirmingReset;
        },
        [confirmingReset],
    );
    const name = stripNetworkSuffix(room.name);
    if (confirmingReset) {
        return (
            <QuestionDialog
                title="Reset link?"
                description={`The current link to “${name}” will stop working for everyone who has it. This can't be undone.`}
                button="Reset link"
                danger
                onFinished={(confirmed) => {
                    setConfirmingReset(false);
                    if (confirmed) void load(true);
                }}
            />
        );
    }
    return (
        <BaseDialog
            className="cirqle_InviteLink"
            title={`Invite to ${community ? "community" : "group"} via link`}
            onFinished={onFinished}
            fixedWidth={false}
        >
            <p className="cirqle_InviteLink_text">
                Anyone with WhatsApp can follow this link to join “{name}”. Only share it with people you trust.
            </p>
            {error && <p className="cirqle_InviteLink_error">{error}</p>}
            {!link && !error && <Spinner />}
            {link && (
                <>
                    <a className="cirqle_InviteLink_link" href={link} target="_blank" rel="noreferrer noopener">
                        {link}
                    </a>
                    <QRCode data={link} className="cirqle_InviteLink_qr" width={200} />
                    <InviteLinkButtons link={link} canReset={canReset} onReset={() => setConfirmingReset(true)} />
                </>
            )}
        </BaseDialog>
    );
}

/** The group's link from the relay bot on open, and a new one on reset; a refusal replaces the link. */
function useInviteLink(
    client: MatrixClient,
    room: Room,
): { link?: string; error?: string; load: (reset: boolean) => Promise<void> } {
    const [link, setLink] = useState<string>();
    const [error, setError] = useState<string>();
    const latestRequest = useRef(0);
    const load = useCallback(
        async (reset: boolean): Promise<void> => {
            const request = ++latestRequest.current;
            setLink(undefined);
            setError(undefined);
            try {
                const result = await fetchInviteLink(client, room, reset);
                if (request === latestRequest.current) setLink(result);
            } catch (e) {
                if (request !== latestRequest.current) return;
                logger.error("CIRQLE invite link failed", e);
                setError(reasonOf(e));
            }
        },
        [client, room],
    );
    useEffect(() => {
        void load(false);
    }, [load]);
    return { link, error, load };
}

interface ButtonsProps {
    link: string;
    canReset: boolean;
    onReset: () => void;
}

function InviteLinkButtons({ link, canReset, onReset }: ButtonsProps): JSX.Element {
    const [copied, setCopied] = useState(false);
    return (
        <div className="cirqle_DeleteDialog_buttons">
            <button
                type="button"
                className="cirqle_DeleteDialog_button"
                onClick={() => void copyPlaintext(link).then(setCopied)}
            >
                {copied ? "Copied" : "Copy link"}
            </button>
            {typeof navigator.share === "function" && (
                <button
                    type="button"
                    className="cirqle_DeleteDialog_button"
                    onClick={() => void navigator.share({ url: link }).catch(() => undefined)}
                >
                    Share link
                </button>
            )}
            {canReset && (
                <button type="button" className="cirqle_DeleteDialog_button cirqle_InviteLink_reset" onClick={onReset}>
                    Reset link
                </button>
            )}
        </div>
    );
}
