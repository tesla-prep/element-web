/*
Copyright 2026 CIRQLE.

SPDX-License-Identifier: AGPL-3.0-only
*/

import React, { type JSX } from "react";

import { type Inbox, inboxNotice, restrictionNotice } from "./CirqleInboxes";
import { pickedInboxes, useRestrictionClock } from "./useCirqleChats";

/**
 * The status lines above the chat list: everything about the picked numbers, and
 * under All numbers only the restrictions of the connected numbers it shows.
 */
export function CirqleInboxNotices({ inboxes }: { inboxes: Inbox[] }): JSX.Element {
    const picked = pickedInboxes(inboxes);
    const all = picked.length === 0;
    const noticed = all ? inboxes.filter((inbox) => inbox.connected) : picked;
    const now = useRestrictionClock(noticed);
    return (
        <>
            {noticed.map((inbox) => {
                const notice = all ? restrictionNotice(inbox, now) : inboxNotice(inbox, now);
                return (
                    notice && (
                        <p key={inbox.spaceId} className="cirqle_ChatList_disconnected" role="status">
                            {inbox.label} — {notice}
                        </p>
                    )
                );
            })}
        </>
    );
}
