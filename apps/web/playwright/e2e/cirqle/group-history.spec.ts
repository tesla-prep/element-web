/*
Copyright 2026 CIRQLE

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { rejectToastIfExists } from "@element-hq/element-web-playwright-common";

import { expect, test } from "../../element-web-test";

test.use({ displayName: "qa-Staff", config: { brand: "CIRQLE Messenger" } });

for (const width of [390, 1024, 1440]) {
    test(`confirms invite-link history sharing at ${width}px`, async ({
        page,
        app,
        user,
        homeserver,
        request,
    }, info) => {
        await page.setViewportSize({ width, height: 900 });
        await rejectToastIfExists(page, "Notifications", { timeout: 10000 });
        const calls: unknown[] = [];
        const cors = {
            "Access-Control-Allow-Origin": "*",
            "Access-Control-Allow-Headers": "*",
            "Access-Control-Allow-Methods": "POST, OPTIONS",
        };
        await page.route("**/_matrix/client/unstable/com.cirqle/share_group_history", async (route) => {
            if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
            calls.push(route.request().postDataJSON());
            return route.fulfill({ status: 200, headers: cors, json: { sent: true } });
        });

        const room = await app.client.createRoom({
            name: "qa-Study group",
            initial_state: [
                { type: "m.room.join_rules", state_key: "", content: { join_rule: "public" } },
                {
                    type: "m.bridge",
                    state_key: "qa/whatsapp",
                    content: {
                        bridgebot: "@whatsappbot:localhost",
                        protocol: { id: "whatsapp" },
                        channel: { id: "123456789@g.us" },
                    },
                },
            ],
        });
        await app.viewRoomById(room);
        await app.client.sendMessage(room, "Welcome to the study group!");

        const guest = await homeserver.registerUser(`whatsapp_lid-${width}123456`, "qa-password", "qa-Avery");
        const joinedAt = Date.now();
        const joined = await request.post(`${homeserver.baseUrl}/_matrix/client/v3/join/${encodeURIComponent(room)}`, {
            headers: { Authorization: `Bearer ${guest.accessToken}` },
            data: { "com.cirqle.wa_history_join_ts": joinedAt },
        });
        expect(joined.ok()).toBe(true);

        const action = page.getByRole("button", { name: "Send message history", exact: true });
        const notice = page.getByText("qa-Avery joined via an invite link.");
        await expect(notice).toBeVisible();
        await expect(action).toBeVisible();
        await page.screenshot({ path: info.outputPath("join.png") });
        await action.click();
        const confirm = page.getByRole("dialog", { name: "Send message history?" });
        await expect(
            confirm.getByText("Send recent messages from “qa-Study group” to qa-Avery on WhatsApp?"),
        ).toBeVisible();
        expect(calls).toEqual([]);
        await page.screenshot({ path: info.outputPath("confirmation.png") });
        await confirm.getByRole("button", { name: "Cancel" }).click();
        await expect(confirm).toBeHidden();
        expect(calls).toEqual([]);

        await action.click();
        await confirm.getByRole("button", { name: "Send message history" }).click();
        await expect(action).toBeHidden();
        await expect(notice).toBeVisible();
        expect(calls).toEqual([{ room_id: room, user_id: guest.userId, joined_at: joinedAt }]);
    });
}
