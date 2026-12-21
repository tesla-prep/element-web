/*
Copyright 2026 CIRQLE

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { EventType, type MatrixEvent, Method, type Room } from "matrix-js-sdk/src/matrix";
import { KnownMembership } from "matrix-js-sdk/src/types";

import { _t } from "../languageHandler";
import { isCirqleMessenger } from "./CirqleFeatures";
import { isWhatsAppGroupGhost } from "./CirqleInboxes";

const HISTORY_JOIN_TS = "com.cirqle.wa_history_join_ts";
const HISTORY_JOIN_WINDOW_MS = 24 * 60 * 60 * 1000;

function isHistoryJoinRecent(joinedAt: number): boolean {
    return Date.now() - joinedAt < HISTORY_JOIN_WINDOW_MS;
}

/** The WhatsApp recipient and the specific join timestamp recorded by the bridge. */
export interface GroupHistoryJoin {
    userId: string;
    joinedAt: number;
}

/** Identifies a recent invite-link join, independently of the recipient's current membership. */
export function groupHistoryJoin(room: Room | undefined, event: MatrixEvent): GroupHistoryJoin | undefined {
    if (!room || event.getType() !== EventType.RoomMember || event.isRedacted()) return;
    const content = event.getContent();
    const joinedAt: unknown = content[HISTORY_JOIN_TS];
    const userId = event.getStateKey();
    if (
        typeof joinedAt !== "number" ||
        !Number.isSafeInteger(joinedAt) ||
        joinedAt <= 0 ||
        !isHistoryJoinRecent(joinedAt) ||
        content.membership !== KnownMembership.Join ||
        event.getPrevContent().membership === KnownMembership.Join ||
        !userId ||
        room.roomId !== event.getRoomId() ||
        !isCirqleMessenger() ||
        !isWhatsAppGroupGhost(room, userId)
    ) {
        return;
    }
    return { userId, joinedAt };
}

/** Checks the bridge's 24-hour window and any membership state known to the client. */
export function canShareGroupHistory(room: Room, { userId, joinedAt }: GroupHistoryJoin): boolean {
    if (!isHistoryJoinRecent(joinedAt)) return false;
    const membership = room.getMember(userId)?.membership;
    return membership === undefined || membership === KnownMembership.Join;
}

/** Asks the relay to share history; the client does not read or supply any messages. */
export async function shareGroupHistory(room: Room, join: GroupHistoryJoin): Promise<void> {
    const response = await room.client.http.authedRequest<{ sent: boolean }>(
        Method.Post,
        "/com.cirqle/share_group_history",
        undefined,
        { room_id: room.roomId, user_id: join.userId, joined_at: join.joinedAt },
        { prefix: "/_matrix/client/unstable" },
    );
    if (response?.sent !== true) throw new Error(_t("cirqle|group_history|not_sent"));
}
