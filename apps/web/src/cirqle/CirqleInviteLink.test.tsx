/*
Copyright 2026 CIRQLE.

SPDX-License-Identifier: AGPL-3.0-only
*/

// @vitest-environment happy-dom

import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "test-utils-rtl";
import { type MatrixClient, MatrixError, MatrixEvent, Method, Room } from "matrix-js-sdk/src/matrix";
import { stubClient } from "test-utils";

import Modal from "../Modal";
import QuestionDialog from "../components/views/dialogs/QuestionDialog";
import { canInviteViaLink, CirqleInviteLinkDialog, communityOf, fetchInviteLink } from "./CirqleInviteLink";

describe("Invite to group via link", () => {
    let client: MatrixClient;

    const room = (id: string, network: string, channel: string, parent?: string, space = false): Room => {
        const created = new Room(id, client, client.getSafeUserId());
        created.name = "CIRQLE | Frisco";
        const state = [
            new MatrixEvent({
                type: "m.bridge",
                state_key: `server/${network}`,
                event_id: `$bridge${id}`,
                room_id: id,
                sender: `@${network}bot:server`,
                content: {
                    bridgebot: `@${network}bot:server`,
                    protocol: { id: network },
                    channel: { id: channel },
                    ...(space ? { "com.beeper.room_type.v2": "space" } : {}),
                },
            }),
        ];
        if (parent) {
            state.push(
                new MatrixEvent({
                    type: "m.space.parent",
                    state_key: parent,
                    event_id: `$parent${id}`,
                    room_id: id,
                    sender: `@${network}bot:server`,
                    content: { canonical: true, via: ["server"] },
                }),
            );
        }
        if (space) {
            state.push(
                new MatrixEvent({
                    type: "m.room.create",
                    state_key: "",
                    event_id: `$create${id}`,
                    room_id: id,
                    sender: `@${network}bot:server`,
                    content: { type: "m.space" },
                }),
            );
        }
        created.currentState.setStateEvents(state);
        return created;
    };

    beforeEach(() => {
        client = stubClient();
        Object.assign(client, {
            http: { authedRequest: vi.fn().mockResolvedValue({ link: "https://chat.whatsapp.com/qaLink" }) },
        });
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    it("is offered in WhatsApp groups only", () => {
        expect(canInviteViaLink(room("!g:server", "whatsapp", "120363413301739487@g.us"))).toBe(true);
        expect(canInviteViaLink(room("!c:server", "whatsapp", "120363000000000000@newsletter"))).toBe(false);
        expect(canInviteViaLink(room("!t:server", "telegram", "chat:4001"))).toBe(false);
    });

    it("finds the community a group names as its parent", () => {
        const community = room("!community:server", "whatsapp", "120363425399200000@g.us", undefined, true);
        vi.mocked(client.getRoom).mockImplementation((id) => (id === community.roomId ? community : null));
        expect(communityOf(client, room("!g:server", "whatsapp", "1@g.us", community.roomId))).toBe(community);
        expect(communityOf(client, room("!h:server", "whatsapp", "2@g.us"))).toBeUndefined();
    });

    it("asks the relay bot for the link, or a new one", async () => {
        const group = room("!g:server", "whatsapp", "1@g.us");
        expect(await fetchInviteLink(client, group, true)).toBe("https://chat.whatsapp.com/qaLink");
        expect(client.http.authedRequest).toHaveBeenCalledWith(
            Method.Post,
            "/com.cirqle/invite_link",
            undefined,
            { room_id: "!g:server", reset: true },
            expect.objectContaining({ prefix: "/_matrix/client/unstable" }),
        );
    });

    it("shows the link with its buttons, Reset link only for an admin number", async () => {
        const group = room("!g:server", "whatsapp", "1@g.us");
        const { unmount } = render(
            <CirqleInviteLinkDialog
                client={client}
                room={group}
                community={false}
                canReset={false}
                onFinished={vi.fn()}
            />,
        );
        expect(await screen.findByText("https://chat.whatsapp.com/qaLink")).toBeTruthy();
        expect(screen.getByRole("button", { name: "Copy link" })).toBeTruthy();
        expect(screen.queryByRole("button", { name: "Reset link" })).toBeNull();
        unmount();
        render(<CirqleInviteLinkDialog client={client} room={group} community canReset onFinished={vi.fn()} />);
        expect(await screen.findByText("Invite to community via link")).toBeTruthy();
        expect(await screen.findByRole("button", { name: "Reset link" })).toBeTruthy();
    });

    it("shows the relay bot's refusal", async () => {
        client.http.authedRequest = vi.fn().mockRejectedValue(
            new MatrixError(
                {
                    errcode: "M_UNKNOWN",
                    error: "WhatsApp lets only group admins share this group's link, and Main #1 is not one.",
                },
                502,
            ),
        );
        vi.spyOn(Modal, "createDialog");
        render(
            <CirqleInviteLinkDialog
                client={client}
                room={room("!g:server", "whatsapp", "1@g.us")}
                community={false}
                canReset={false}
                onFinished={vi.fn()}
            />,
        );
        await waitFor(() =>
            expect(
                screen.getByText("WhatsApp lets only group admins share this group's link, and Main #1 is not one."),
            ).toBeTruthy(),
        );
        expect(screen.queryByRole("button", { name: "Copy link" })).toBeNull();
    });
    it.each([
        ["confirming asks WhatsApp for a new link", true],
        ["cancelling sends nothing", false],
    ])("Reset link asks first: %s", async (_, confirmed) => {
        const request = vi
            .fn()
            .mockResolvedValueOnce({ link: "https://chat.whatsapp.com/qaLink" })
            .mockResolvedValueOnce({ link: "https://chat.whatsapp.com/qaNewLink" });
        client.http.authedRequest = request;
        vi.spyOn(Modal, "createDialog").mockImplementation(
            () =>
                ({ finished: Promise.resolve([confirmed]), close: vi.fn() }) as unknown as ReturnType<
                    typeof Modal.createDialog
                >,
        );
        render(
            <CirqleInviteLinkDialog
                client={client}
                room={room("!g:server", "whatsapp", "1@g.us")}
                community={false}
                canReset
                onFinished={vi.fn()}
            />,
        );
        await act(async () => fireEvent.click(await screen.findByRole("button", { name: "Reset link" })));

        expect(Modal.createDialog).toHaveBeenCalledWith(
            QuestionDialog,
            expect.objectContaining({ title: "Reset link?", button: "Reset link", danger: true }),
        );
        if (confirmed) {
            expect(await screen.findByText("https://chat.whatsapp.com/qaNewLink")).toBeTruthy();
            expect(request).toHaveBeenCalledTimes(2);
            expect(request.mock.calls[1][3]).toEqual({ room_id: "!g:server", reset: true });
        } else {
            expect(screen.getByText("https://chat.whatsapp.com/qaLink")).toBeTruthy();
            expect(request).toHaveBeenCalledTimes(1);
            expect(request.mock.calls[0][3]).toEqual({ room_id: "!g:server", reset: false });
        }
    });

    it("says the server needs an update while the homeserver does not know the route", async () => {
        client.http.authedRequest = vi
            .fn()
            .mockRejectedValue(new MatrixError({ errcode: "M_UNRECOGNIZED", error: "Unrecognized request" }, 404));
        render(
            <CirqleInviteLinkDialog
                client={client}
                room={room("!g:server", "whatsapp", "1@g.us")}
                community={false}
                canReset={false}
                onFinished={vi.fn()}
            />,
        );
        expect(await screen.findByText("This isn't available yet: the server needs an update.")).toBeTruthy();
    });
});
