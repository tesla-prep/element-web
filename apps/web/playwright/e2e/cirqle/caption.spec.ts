/*
Copyright 2026 CIRQLE.

SPDX-License-Identifier: AGPL-3.0-only
*/

// A picture and the text typed in a WhatsApp chat go as one message (VLA-1735):
// the upload window offers "Add a caption" with the typed text, and Send makes
// one m.image event with the caption as its body. The room only looks bridged
// (m.bridge and com.beeper.room_features); the homeserver is the usual Synapse.

import { rejectToastIfExists } from "@element-hq/element-web-playwright-common";

import { test, expect } from "../../element-web-test";
import { getSampleFilePath } from "../../sample-files";

test.describe("CIRQLE file captions", () => {
    test.use({ displayName: "qa-Staff", config: { brand: "CIRQLE Messenger" } });

    test("sends a picture with the typed text as one captioned event", async ({ page, app, user }) => {
        const roomId = await app.client.createRoom({
            name: "qa-WhatsApp chat",
            initial_state: [
                { type: "m.bridge", state_key: "qa/whatsapp", content: { protocol: { id: "whatsapp" } } },
                {
                    type: "com.beeper.room_features",
                    state_key: "qa/whatsapp",
                    content: { file: { "m.image": { caption: 2 }, "m.file": { caption: 2 } } },
                },
            ],
        });
        await app.viewRoomById(roomId);
        // Element's "Notifications" toast would cover the composer
        await rejectToastIfExists(page, "Notifications", { timeout: 10000 });

        const composer = app.getComposerField();
        await composer.click();
        await page.keyboard.type("qa-Hello **everyone**");
        // What the Attachment button opens: the room's file input
        await page.locator('input[type="file"]').first().setInputFiles(getSampleFilePath("riot.png"));

        const dialog = page.locator(".mx_Dialog");
        const caption = dialog.getByRole("textbox", { name: "Add a caption" });
        await expect(caption).toHaveText("qa-Hello **everyone**");
        await caption.click();
        await page.keyboard.press("ControlOrMeta+End");
        await page.keyboard.type(", the picture");
        await page.screenshot({ path: test.info().outputPath("caption-window.png") });
        await dialog.getByRole("button", { name: "Send" }).click();

        const sent = (): Promise<Record<string, unknown>[]> =>
            page.evaluate(
                ([id, sender]) =>
                    window.mxMatrixClientPeg
                        .get()!
                        .getRoom(id)!
                        .getLiveTimeline()
                        .getEvents()
                        .filter((e) => e.getType() === "m.room.message" && e.getSender() === sender)
                        .map((e) => e.getContent()),
                [roomId, user.userId],
            );
        await expect.poll(async () => (await sent()).length).toBe(1);
        await expect(composer).toHaveText("");
        await page.screenshot({ path: test.info().outputPath("sent.png") });
        expect((await sent())[0]).toMatchObject({
            msgtype: "m.image",
            body: "qa-Hello **everyone**, the picture",
            filename: "riot.png",
            format: "org.matrix.custom.html",
            formatted_body: "qa-Hello <strong>everyone</strong>, the picture",
        });
    });
});
