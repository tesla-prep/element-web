/*
Copyright 2026 CIRQLE.

SPDX-License-Identifier: AGPL-3.0-only
*/

// @vitest-environment happy-dom

import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "test-utils-rtl";
import { type IEventRelation, type MatrixClient, MatrixEvent, Room } from "matrix-js-sdk/src/matrix";
import { createTestClient } from "test-utils";

import SdkConfig from "../SdkConfig";
import Modal from "../Modal";
import ContentMessages from "../ContentMessages";
import EditorModel from "../editor/model";
import { createPartCreator } from "../editor/__mocks__";
import { createMessageContent } from "../components/views/rooms/SendMessageComposer";
import UploadConfirmDialog from "../components/views/dialogs/UploadConfirmDialog";
import { doMaybeLocalRoomAction } from "../utils/local-room";
import { CIRQLE_BRAND } from "./CirqleFeatures";
import { ROOM_FEATURES_EVENT } from "./CirqleDelivery";
import { addCirqleCaptionDraft, cirqleDraftKey } from "./CirqleCaption";

vi.mock("../utils/local-room", () => ({ doMaybeLocalRoomAction: vi.fn() }));

const ROOM = "!chat:server";
const THREAD: IEventRelation = { rel_type: "m.thread", event_id: "$thread" };
const pdf = (name = "guide.pdf"): File => new File(["pdf"], name, { type: "application/pdf" });
const song = new File(["mp3"], "song.mp3", { type: "audio/mpeg" });

describe("CIRQLE captions", () => {
    let client: MatrixClient;
    let room: Room;
    let forget: Array<() => void>;
    /** The caption each upload window started with. */
    let offered: Array<string | undefined>;
    /** What the person leaves in the field: given what the window started with. */
    let answer: (caption: string | undefined) => string | undefined;
    /** Whether the person confirms the window or closes it. */
    let confirm: boolean;

    const state = (type: string, content: object): MatrixEvent =>
        new MatrixEvent({ type, state_key: "", event_id: "$" + type, room_id: ROOM, sender: "@bot:server", content });

    /** An input like SendMessageComposer's: a real editor model and its message builder. */
    const input = (relation?: IEventRelation): { model: EditorModel; clear: ReturnType<typeof vi.fn> } => {
        const pc = createPartCreator();
        const model = new EditorModel(
            [pc.plain("Hi "), pc.userPill("Anna", "@anna:server"), pc.plain(", **see** the guide")],
            pc,
        );
        const clear = vi.fn(() => model.reset([]));
        forget.push(
            addCirqleCaptionDraft({
                key: () => cirqleDraftKey(ROOM, relation),
                model,
                content: createMessageContent,
                clear,
            }),
        );
        return { model, clear };
    };

    /** Sends as the upload does and waits until every file has gone or failed. */
    const send = async (files: File[], relation?: IEventRelation): Promise<void> => {
        const messages = new ContentMessages();
        const sendOne = messages.sendContentToRoom.bind(messages);
        const going: Promise<void>[] = [];
        vi.spyOn(messages, "sendContentToRoom").mockImplementation((...args) => {
            const one = sendOne(...args);
            going.push(one);
            return one;
        });
        await messages.sendContentListToRoom(files, ROOM, relation, undefined, client);
        await Promise.allSettled(going);
    };
    const sent = (): Record<string, any>[] => vi.mocked(client.sendMessage).mock.calls.map((call) => call[2] as any);

    beforeEach(() => {
        SdkConfig.put({ brand: CIRQLE_BRAND });
        client = createTestClient();
        room = new Room(ROOM, client, client.getSafeUserId());
        room.currentState.setStateEvents([
            state("m.bridge", { protocol: { id: "whatsapp" } }),
            state(ROOM_FEATURES_EVENT, { file: { "m.file": { caption: 2 }, "m.audio": { caption: -1 } } }),
        ]);
        vi.mocked(client.getRoom).mockReturnValue(room);
        vi.mocked(client.getMediaConfig).mockResolvedValue({});
        vi.mocked(client.uploadContent).mockResolvedValue({ content_uri: "mxc://server/file" });
        vi.mocked(client.sendMessage).mockResolvedValue({ event_id: "$sent" });
        vi.mocked(doMaybeLocalRoomAction).mockImplementation((roomId, fn) => fn(roomId));
        forget = [];
        offered = [];
        answer = (caption) => caption;
        confirm = true;
        vi.spyOn(Modal, "createDialog").mockImplementation((component: unknown, props?: any) => {
            if (component !== UploadConfirmDialog) return { finished: new Promise(() => {}), close: vi.fn() } as any;
            offered.push(props.caption);
            return { finished: Promise.resolve([confirm, false, answer(props.caption)]) } as any;
        });
    });

    afterEach(() => {
        forget.forEach((f) => f());
        vi.restoreAllMocks();
        SdkConfig.reset();
    });

    it("sends the file and the typed text as one event and empties the input", async () => {
        const { clear } = input();
        await send([pdf()]);
        expect(offered).toEqual(["Hi Anna, **see** the guide"]);
        expect(sent()).toHaveLength(1);
        expect(sent()[0]).toMatchObject({
            "msgtype": "m.file",
            "body": "Hi Anna, **see** the guide",
            "filename": "guide.pdf",
            "format": "org.matrix.custom.html",
            "m.mentions": { user_ids: ["@anna:server"] },
        });
        expect(sent()[0].formatted_body).toContain("<strong>see</strong>");
        expect(sent()[0].formatted_body).toContain("https://matrix.to/#/@anna:server");
        expect(clear).toHaveBeenCalled();
    });

    it("keeps the mention when the caption is changed in the window", async () => {
        input();
        answer = (caption) => caption + "!";
        await send([pdf()]);
        expect(sent()[0]).toMatchObject({
            "body": "Hi Anna, **see** the guide!",
            "m.mentions": { user_ids: ["@anna:server"] },
        });
        expect(sent()[0].formatted_body).toContain("https://matrix.to/#/@anna:server");
    });

    it("sends the file as before and keeps the input when the caption is emptied", async () => {
        const { clear } = input();
        answer = () => "";
        await send([pdf()]);
        expect(sent()[0].body).toBe("guide.pdf");
        expect(sent()[0]).not.toHaveProperty("filename");
        expect(clear).not.toHaveBeenCalled();
    });

    it("offers the caption again after the file failed to go, keeping the input", async () => {
        const { clear, model } = input();
        vi.mocked(client.uploadContent).mockRejectedValueOnce(new Error("offline"));
        answer = () => "Edited in the window";
        await send([pdf()]);
        expect(sent()).toHaveLength(0);
        expect(clear).not.toHaveBeenCalled();
        expect(model.parts.map((p) => p.text).join("")).toBe("Hi Anna, **see** the guide");

        answer = (caption) => caption;
        await send([pdf()]);
        expect(offered[1]).toBe("Edited in the window");
        expect(sent()[0].body).toBe("Edited in the window");
        expect(clear).toHaveBeenCalled();
    });

    it("takes the caption from the input the file comes from: a thread's, not the main timeline's", async () => {
        const main = input();
        const thread = input(THREAD);
        thread.model.reset([thread.model.partCreator.plain("In the thread").serialize()]);
        await send([pdf()], THREAD);
        expect(offered).toEqual(["In the thread"]);
        expect(thread.clear).toHaveBeenCalled();
        expect(main.clear).not.toHaveBeenCalled();
    });

    it("leaves the input alone when something new was typed while the file was going", async () => {
        const { clear, model } = input();
        let release!: () => void;
        vi.mocked(client.uploadContent).mockImplementationOnce(
            () => new Promise((resolve) => (release = () => resolve({ content_uri: "mxc://server/file" }))),
        );
        const going = send([pdf()]);
        await vi.waitFor(() => expect(release).toBeDefined());
        model.reset([model.partCreator.plain("Next post").serialize()]);
        release();
        await going;
        expect(sent()).toHaveLength(1);
        expect(clear).not.toHaveBeenCalled();
    });

    it("gives only the first of several files a caption", async () => {
        input();
        await send([pdf("a.pdf"), pdf("b.pdf")]);
        expect(offered).toEqual(["Hi Anna, **see** the guide", undefined]);
        expect(sent().map((c) => c.body)).toEqual(["Hi Anna, **see** the guide", "b.pdf"]);
    });

    it("offers no caption where WhatsApp drops it, in Telegram or in stock Element", async () => {
        input();
        confirm = false;
        await send([song]);
        room.currentState.setStateEvents([state("m.bridge", { protocol: { id: "telegram" } })]);
        await send([pdf()]);
        room.currentState.setStateEvents([state("m.bridge", { protocol: { id: "whatsapp" } })]);
        SdkConfig.put({ brand: "Element" });
        await send([pdf()]);
        expect(offered).toEqual([undefined, undefined, undefined]);
    });

    describe("the window", () => {
        it("shows the caption with Send, and Enter sends what is in the field", () => {
            const onFinished = vi.fn();
            render(<UploadConfirmDialog file={pdf()} caption="Hello, Anna" onFinished={onFinished} />);
            const field = screen.getByRole("textbox", { name: "Add a caption" });
            expect(field).toHaveValue("Hello, Anna");
            expect(screen.getByRole("button", { name: "Send" })).toBeInTheDocument();
            fireEvent.change(field, { target: { value: "Hello, everyone" } });
            fireEvent.keyDown(field, { key: "Enter" });
            expect(onFinished).toHaveBeenCalledWith(true, false, "Hello, everyone");
        });

        it("keeps Shift+Enter for a new line", () => {
            const onFinished = vi.fn();
            render(<UploadConfirmDialog file={pdf()} caption="Hello" onFinished={onFinished} />);
            fireEvent.keyDown(screen.getByRole("textbox", { name: "Add a caption" }), { key: "Enter", shiftKey: true });
            expect(onFinished).not.toHaveBeenCalled();
        });

        it("stays Element's Upload window without a caption", () => {
            const onFinished = vi.fn();
            render(<UploadConfirmDialog file={pdf()} onFinished={onFinished} />);
            expect(screen.queryByRole("textbox", { name: "Add a caption" })).toBeNull();
            fireEvent.click(screen.getByRole("button", { name: "Upload" }));
            expect(onFinished).toHaveBeenCalledWith(true, false, undefined);
        });
    });
});
