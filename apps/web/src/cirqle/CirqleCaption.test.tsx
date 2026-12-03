/*
Copyright 2026 CIRQLE.

SPDX-License-Identifier: AGPL-3.0-only
*/

// @vitest-environment happy-dom

import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "test-utils-rtl";
import { type MatrixClient, MatrixEvent, Room } from "matrix-js-sdk/src/matrix";
import { stubClient } from "test-utils";

import SdkConfig from "../SdkConfig";
import type EditorModel from "../editor/model";
import UploadConfirmDialog from "../components/views/dialogs/UploadConfirmDialog";
import { CIRQLE_BRAND } from "./CirqleFeatures";
import { ROOM_FEATURES_EVENT } from "./CirqleDelivery";
import {
    type CirqleCaptionDraft,
    cirqleCaptionFor,
    cirqleCaptionSent,
    setCirqleCaptionDraft,
    takeCirqleCaption,
} from "./CirqleCaption";

const ROOM = "!chat:server";
const image = new File(["png"], "flyer.png", { type: "image/png" });
const pdf = new File(["pdf"], "SAT 2027.pdf", { type: "application/pdf" });
const song = new File(["mp3"], "song.mp3", { type: "audio/mpeg" });

describe("CIRQLE captions", () => {
    let client: MatrixClient;
    let room: Room;
    let draft: CirqleCaptionDraft;
    let forget: () => void;

    const typed = (...texts: string[]): CirqleCaptionDraft => ({
        model: { parts: texts.map((text) => ({ text })) } as unknown as EditorModel,
        content: vi.fn((replyToEvent?: MatrixEvent) => ({
            "msgtype": "m.text",
            "body": texts.join(""),
            "format": "org.matrix.custom.html",
            "formatted_body": "<b>typed</b>",
            "m.mentions": { user_ids: replyToEvent ? [replyToEvent.getSender()] : ["@anna:server"] },
            "m.relates_to": { "m.in_reply_to": { event_id: "$x" } },
        })),
        clear: vi.fn(),
    });

    beforeEach(() => {
        client = stubClient();
        SdkConfig.put({ brand: CIRQLE_BRAND });
        room = new Room(ROOM, client, client.getSafeUserId());
        draft = typed("Hello, ", "Anna");
        forget = setCirqleCaptionDraft(ROOM, draft);
    });

    afterEach(() => {
        forget();
        SdkConfig.reset();
    });

    const features = (file: Record<string, { caption: number }>): void =>
        room.currentState.setStateEvents([
            new MatrixEvent({
                type: ROOM_FEATURES_EVENT,
                state_key: "server/whatsapp",
                event_id: "$features",
                room_id: ROOM,
                sender: "@whatsappbot:server",
                content: { file },
            }),
        ]);

    it("starts the first file's caption with what was typed", () => {
        expect(cirqleCaptionFor(room, image, 0)).toBe("Hello, Anna");
        expect(cirqleCaptionFor(room, pdf, 1)).toBeUndefined();
    });

    it("offers a caption only where the network keeps one for that kind of file", () => {
        features({ "m.image": { caption: 2 }, "m.file": { caption: 2 }, "m.audio": { caption: -1 } });
        expect(cirqleCaptionFor(room, image, 0)).toBe("Hello, Anna");
        expect(cirqleCaptionFor(room, pdf, 0)).toBe("Hello, Anna");
        expect(cirqleCaptionFor(room, song, 0)).toBeUndefined();
    });

    it("gives an empty caption field when nothing was typed, and none in stock Element", () => {
        forget();
        expect(cirqleCaptionFor(room, image, 0)).toBe("");
        SdkConfig.put({ brand: "Element" });
        expect(cirqleCaptionFor(room, image, 0)).toBeUndefined();
    });

    it("keeps the typed text's formatting and mentions, and empties the input once the file is sent", () => {
        const caption = takeCirqleCaption(ROOM, "Hello, Anna", client.getSafeUserId(), undefined);
        expect(caption).toEqual({
            "body": "Hello, Anna",
            "format": "org.matrix.custom.html",
            "formatted_body": "<b>typed</b>",
            "m.mentions": { user_ids: ["@anna:server"] },
        });
        expect(draft.clear).not.toHaveBeenCalled();
        cirqleCaptionSent(ROOM, caption);
        expect(draft.clear).toHaveBeenCalled();
    });

    it("leaves the input alone when something new was typed while the file was going", () => {
        const caption = takeCirqleCaption(ROOM, "Hello, Anna", client.getSafeUserId(), undefined);
        forget();
        draft = typed("Hello, Anna", " and Bob");
        forget = setCirqleCaptionDraft(ROOM, draft);
        cirqleCaptionSent(ROOM, caption);
        expect(draft.clear).not.toHaveBeenCalled();
    });

    it("reads a caption changed in the window as Markdown", () => {
        const caption = takeCirqleCaption(ROOM, "**SAT** on Saturday", client.getSafeUserId(), undefined);
        expect(caption?.body).toBe("**SAT** on Saturday");
        expect(caption?.formatted_body).toBe("<strong>SAT</strong> on Saturday");
        expect(draft.content).not.toHaveBeenCalled();
        cirqleCaptionSent(ROOM, caption);
        expect(draft.clear).toHaveBeenCalled();
    });

    it("sends no caption and keeps the input when the field was emptied", () => {
        const caption = takeCirqleCaption(ROOM, "  ", client.getSafeUserId(), undefined);
        expect(caption).toBeUndefined();
        cirqleCaptionSent(ROOM, caption);
        expect(draft.clear).not.toHaveBeenCalled();
    });

    describe("the window", () => {
        it("shows the caption with Send, and Enter sends what is in the field", () => {
            const onFinished = vi.fn();
            render(<UploadConfirmDialog file={image} caption="Hello, Anna" onFinished={onFinished} />);
            const field = screen.getByRole("textbox", { name: "Add a caption" });
            expect(field).toHaveValue("Hello, Anna");
            expect(screen.getByRole("button", { name: "Send" })).toBeInTheDocument();
            fireEvent.change(field, { target: { value: "Hello, everyone" } });
            fireEvent.keyDown(field, { key: "Enter" });
            expect(onFinished).toHaveBeenCalledWith(true, false, "Hello, everyone");
        });

        it("keeps Shift+Enter for a new line", () => {
            const onFinished = vi.fn();
            render(<UploadConfirmDialog file={image} caption="Hello" onFinished={onFinished} />);
            fireEvent.keyDown(screen.getByRole("textbox", { name: "Add a caption" }), { key: "Enter", shiftKey: true });
            expect(onFinished).not.toHaveBeenCalled();
        });

        it("stays Element's Upload window without a caption", () => {
            const onFinished = vi.fn();
            render(<UploadConfirmDialog file={pdf} onFinished={onFinished} />);
            expect(screen.queryByRole("textbox", { name: "Add a caption" })).toBeNull();
            fireEvent.click(screen.getByRole("button", { name: "Upload" }));
            expect(onFinished).toHaveBeenCalledWith(true, false, undefined);
        });
    });
});
