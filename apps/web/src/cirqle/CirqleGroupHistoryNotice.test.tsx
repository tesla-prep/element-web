/*
Copyright 2026 CIRQLE

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

// @vitest-environment happy-dom

import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EventType, type MatrixClient, MatrixError, MatrixEvent, Method, Room } from "matrix-js-sdk/src/matrix";
import { KnownMembership } from "matrix-js-sdk/src/types";
import { type I18nApi } from "@element-hq/web-shared-components";
import { stubClient } from "test-utils";
import { act, fireEvent, render, screen, within } from "test-utils-rtl";

import Modal from "../Modal";
import SdkConfig from "../SdkConfig";
import type { ModuleApi } from "../modules/Api";
import { CIRQLE_BRAND } from "./CirqleFeatures";
import { groupHistoryJoin } from "./CirqleGroupHistory";
import { CirqleGroupHistoryNotice } from "./CirqleGroupHistoryNotice";

const ROOM_ID = "!room:server";
const RECIPIENT = "@whatsapp_lid-123456789:server";
const JOINED_AT = 1_795_000_000_000;
const DAY_MS = 24 * 60 * 60 * 1000;
const SEND = "Send message history";

function membership(
    marker: unknown = JOINED_AT,
    stateKey = RECIPIENT,
    current = KnownMembership.Join,
    previous = KnownMembership.Leave,
): MatrixEvent {
    return new MatrixEvent({
        type: EventType.RoomMember,
        sender: stateKey,
        state_key: stateKey,
        event_id: `$${current}`,
        room_id: ROOM_ID,
        origin_server_ts: JOINED_AT + 1,
        content: { "membership": current, "displayname": "Avery (WA)", "com.cirqle.wa_history_join_ts": marker },
        unsigned: { prev_content: { membership: previous } },
    });
}

describe("WhatsApp group history", () => {
    let client: MatrixClient;
    let originalModuleApi: ModuleApi;
    const request = vi.fn();

    function room(channel = "1234@g.us", network = "whatsapp"): Room {
        const created = new Room(ROOM_ID, client, client.getSafeUserId());
        created.name = "Study group (WA)";
        created.currentState.setStateEvents([
            new MatrixEvent({
                type: "m.bridge",
                state_key: `server/${network}`,
                event_id: "$bridge",
                room_id: ROOM_ID,
                sender: `@${network}bot:server`,
                content: { bridgebot: `@${network}bot:server`, protocol: { id: network }, channel: { id: channel } },
            }),
        ]);
        return created;
    }

    function notice(group: Room, event = membership()): React.ReactElement {
        const join = groupHistoryJoin(group, event)!;
        return (
            <ul>
                <CirqleGroupHistoryNotice room={group} event={event} join={join} />
            </ul>
        );
    }

    async function openConfirm(): Promise<HTMLElement> {
        await act(async () => fireEvent.click(screen.getByRole("button", { name: SEND })));
        return screen.findByRole("dialog", { name: "Send message history?" });
    }

    beforeEach(() => {
        vi.spyOn(Date, "now").mockReturnValue(JOINED_AT + 1);
        client = stubClient();
        request.mockReset().mockResolvedValue({ sent: true });
        Object.assign(client, { http: { authedRequest: request } });
        SdkConfig.put({ brand: CIRQLE_BRAND });
        originalModuleApi = window.mxModuleApi;
        window.mxModuleApi = { i18n: {} as I18nApi } as ModuleApi;
    });

    afterEach(async () => {
        await act(async () => Modal.forceCloseAllModals());
        window.mxModuleApi = originalModuleApi;
        SdkConfig.reset();
        vi.restoreAllMocks();
    });

    it("uses the marker, not the Matrix event origin timestamp", () => {
        expect(groupHistoryJoin(room(), membership())).toEqual({ userId: RECIPIENT, joinedAt: JOINED_AT });
    });

    it("omits the history row once the marked join reaches 24 hours old", () => {
        const group = room();
        const event = membership();
        vi.mocked(Date.now).mockReturnValue(JOINED_AT + DAY_MS - 1);
        expect(groupHistoryJoin(group, event)).toBeDefined();
        vi.mocked(Date.now).mockReturnValue(JOINED_AT + DAY_MS);
        expect(groupHistoryJoin(group, event)).toBeUndefined();
    });

    it.each([null, "1795000000000", NaN, Infinity, -1, 0, 1.5])("rejects an invalid marker (%s)", (marker) => {
        expect(groupHistoryJoin(room(), membership(marker))).toBeUndefined();
    });

    it("rejects ordinary joins, profile edits, leaves, redactions and non-bridge users", () => {
        const group = room();
        const unmarked = membership();
        delete unmarked.getContent()["com.cirqle.wa_history_join_ts"];
        const redacted = membership();
        vi.spyOn(redacted, "isRedacted").mockReturnValue(true);
        for (const event of [
            unmarked,
            membership(JOINED_AT, RECIPIENT, KnownMembership.Join, KnownMembership.Join),
            membership(JOINED_AT, RECIPIENT, KnownMembership.Leave, KnownMembership.Join),
            membership(JOINED_AT, "@staff:server"),
            membership(JOINED_AT, "@whatsapp_lid-123456789:other-server"),
            redacted,
        ]) {
            expect(groupHistoryJoin(group, event)).toBeUndefined();
        }
    });

    it("rejects private chats, newsletters, Telegram groups, unbridged Matrix rooms and stock Element", () => {
        const event = membership();
        expect(groupHistoryJoin(room("1234@lid"), event)).toBeUndefined();
        expect(groupHistoryJoin(room("1234@newsletter"), event)).toBeUndefined();
        expect(groupHistoryJoin(room("chat:1234", "telegram"), event)).toBeUndefined();
        expect(groupHistoryJoin(new Room(ROOM_ID, client, client.getSafeUserId()), event)).toBeUndefined();
        SdkConfig.reset();
        expect(groupHistoryJoin(room(), event)).toBeUndefined();
    });

    it("describes the participant and group, and cancelling sends nothing", async () => {
        render(notice(room()));
        expect(screen.getByText("Avery joined via an invite link.")).toBeVisible();
        const dialog = await openConfirm();
        expect(within(dialog).getByText("Send recent messages from “Study group” to Avery on WhatsApp?")).toBeVisible();
        expect(request).not.toHaveBeenCalled();
        await act(async () => fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" })));
        expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
        expect(request).not.toHaveBeenCalled();
        expect(screen.getByRole("button", { name: SEND })).toBeEnabled();
    });

    it("sends room, recipient and timestamp only after confirmation, and hides the action after success", async () => {
        const group = room();
        const pending = Promise.withResolvers<{ sent: boolean }>();
        request.mockReturnValue(pending.promise);
        const { unmount } = render(notice(group));
        const dialog = await openConfirm();
        await act(async () => fireEvent.click(within(dialog).getByRole("button", { name: SEND })));
        expect(request).toHaveBeenCalledExactlyOnceWith(
            Method.Post,
            "/com.cirqle/share_group_history",
            undefined,
            { room_id: ROOM_ID, user_id: RECIPIENT, joined_at: JOINED_AT },
            { prefix: "/_matrix/client/unstable" },
        );
        expect(screen.getByRole("button", { name: "Sending message history…" })).toBeDisabled();
        await act(async () => pending.resolve({ sent: true }));
        unmount();
        render(notice(group));
        expect(screen.getByText("Avery joined via an invite link.")).toBeVisible();
        expect(screen.queryByRole("button", { name: SEND })).not.toBeInTheDocument();
        expect(request).toHaveBeenCalledTimes(1);
    });

    it.each([
        [403, "M_FORBIDDEN", "Only admins can send history.", "Only admins can send history."],
        [404, "M_UNRECOGNIZED", "Unrecognized request", "This isn't available yet: the server needs an update."],
    ])("shows a normalized denial (%s) and keeps the action", async (status, errcode, error, display) => {
        request.mockRejectedValue(new MatrixError({ errcode, error }, status));
        render(notice(room()));
        const dialog = await openConfirm();
        await act(async () => fireEvent.click(within(dialog).getByRole("button", { name: SEND })));
        const refusal = await screen.findByRole("dialog", { name: "Couldn't send message history" });
        expect(within(refusal).getByText(display)).toBeVisible();
        expect(screen.getByRole("button", { name: SEND })).toBeEnabled();
    });

    it("does not treat sent:false as success", async () => {
        request.mockResolvedValue({ sent: false });
        render(notice(room()));
        const dialog = await openConfirm();
        await act(async () => fireEvent.click(within(dialog).getByRole("button", { name: SEND })));
        expect(await screen.findByText("The server did not confirm that the history was sent.")).toBeVisible();
        expect(screen.getByRole("button", { name: SEND })).toBeEnabled();
    });

    it("does not send if the join expires while confirmation is open", async () => {
        render(notice(room()));
        const dialog = await openConfirm();
        vi.mocked(Date.now).mockReturnValue(JOINED_AT + DAY_MS);
        await act(async () => fireEvent.click(within(dialog).getByRole("button", { name: SEND })));
        expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
        expect(request).not.toHaveBeenCalled();
    });

    it("suppresses the action and rechecks confirmation when the recipient has left", async () => {
        const group = room();
        group.currentState.setStateEvents([membership()]);
        render(notice(group));
        const dialog = await openConfirm();
        await act(async () => group.currentState.setStateEvents([membership(null, RECIPIENT, KnownMembership.Leave)]));
        expect(screen.getAllByRole("button", { name: SEND })).toHaveLength(1);
        await act(async () => fireEvent.click(within(dialog).getByRole("button", { name: SEND })));
        expect(request).not.toHaveBeenCalled();
        expect(screen.queryByRole("button", { name: SEND })).not.toBeInTheDocument();
    });
});
