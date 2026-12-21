/*
Copyright 2026 CIRQLE

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import React, { type JSX, useCallback, useSyncExternalStore } from "react";
import { type MatrixEvent, type Room, RoomStateEvent } from "matrix-js-sdk/src/matrix";

import { useTypedEventEmitterState } from "../hooks/useEventEmitter";
import { _t } from "../languageHandler";
import Modal from "../Modal";
import ErrorDialog from "../components/views/dialogs/ErrorDialog";
import QuestionDialog from "../components/views/dialogs/QuestionDialog";
import { canShareGroupHistory, type GroupHistoryJoin, shareGroupHistory } from "./CirqleGroupHistory";
import { reasonOf } from "./CirqleGroupAdmin";
import { formatPhone, memberName, stripNetworkSuffix } from "./CirqleInboxes";

type ShareStatus = "sending" | "sent";
const statusByRoom = new WeakMap<Room, Map<string, ShareStatus>>();
const statusUpdates = new EventTarget();

function subscribe(listener: () => void): () => void {
    statusUpdates.addEventListener("change", listener);
    return () => statusUpdates.removeEventListener("change", listener);
}

function participantName(room: Room, event: MatrixEvent, userId: string): string {
    const member = room.getMember(userId);
    const displayName: unknown = event.getContent().displayname;
    if (typeof displayName === "string" && displayName.trim() && displayName !== userId) {
        return stripNetworkSuffix(displayName);
    }
    if (member && memberName(member) !== userId) return stripNetworkSuffix(memberName(member));
    const phone = userId.match(/^@whatsapp_(\d+):/)?.[1];
    return phone ? formatPhone(phone) : userId;
}

interface Props {
    /** The WhatsApp group in whose timeline the join appeared. */
    room: Room;
    /** The marked membership state event. */
    event: MatrixEvent;
    /** The validated recipient and timestamp from that event. */
    join: GroupHistoryJoin;
}

/** The invite-link join notice and its optional action. */
export function CirqleGroupHistoryNotice({ room, event, join }: Props): JSX.Element {
    const key = `${join.userId}/${join.joinedAt}`;
    const getStatus = (): ShareStatus | undefined => statusByRoom.get(room)?.get(key);
    const status = useSyncExternalStore(subscribe, getStatus);
    const canShare = useTypedEventEmitterState(
        room,
        RoomStateEvent.Members,
        useCallback(() => canShareGroupHistory(room, join), [room, join]),
    );
    const participant = participantName(room, event, join.userId);
    const send = _t("cirqle|group_history|send");
    const confirm = async (): Promise<void> => {
        if (!canShareGroupHistory(room, join) || getStatus()) return;
        const { finished } = Modal.createDialog(QuestionDialog, {
            title: _t("cirqle|group_history|confirm_title"),
            description: _t("cirqle|group_history|confirm_description", {
                participant,
                group: stripNetworkSuffix(room.name),
            }),
            button: send,
            focus: false,
        });
        const [confirmed] = await finished;
        if (!confirmed || !canShareGroupHistory(room, join) || getStatus()) return;
        const statuses = statusByRoom.get(room) ?? new Map<string, ShareStatus>();
        statusByRoom.set(room, statuses);
        statuses.set(key, "sending");
        statusUpdates.dispatchEvent(new Event("change"));
        try {
            await shareGroupHistory(room, join);
            statuses.set(key, "sent");
        } catch (error) {
            statuses.delete(key);
            Modal.createDialog(ErrorDialog, {
                title: _t("cirqle|group_history|error_title"),
                description: reasonOf(error),
            });
        } finally {
            statusUpdates.dispatchEvent(new Event("change"));
        }
    };
    return (
        <li className="cirqle_GroupHistoryNotice" data-event-id={event.getId()} data-scroll-tokens={event.getId()}>
            <div className="cirqle_GroupHistoryNotice_content">
                <span>{_t("cirqle|group_history|joined", { participant })}</span>
                {canShare && status !== "sent" && (
                    <button type="button" disabled={status === "sending"} onClick={() => void confirm()}>
                        {status === "sending" ? _t("cirqle|group_history|sending") : send}
                    </button>
                )}
            </div>
        </li>
    );
}
