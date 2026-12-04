/*
Copyright 2026 CIRQLE.

SPDX-License-Identifier: AGPL-3.0-only
*/

// @vitest-environment happy-dom

import "vitest-canvas-mock";
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "test-utils-rtl";
import { HTTPError, type IEventRelation, type MatrixClient, MatrixEvent, Room } from "matrix-js-sdk/src/matrix";
import { getRoomContext, stubClient } from "test-utils";

import SdkConfig from "../SdkConfig";
import Modal from "../Modal";
import ContentMessages from "../ContentMessages";
import defaultDispatcher from "../dispatcher/dispatcher";
import MatrixClientContext from "../contexts/MatrixClientContext";
import { SDKContext } from "../contexts/SDKContext";
import { SDKContextClass } from "../contexts/SDKContextClass";
import { ScopedRoomContextProvider } from "../contexts/ScopedRoomContext";
import { TimelineRenderingType } from "../contexts/RoomContext";
import { RoomUploadContextProvider } from "../viewmodels/room/RoomUploadViewModel";
import { MessageComposerUrlPreviewViewModel } from "../viewmodels/composer/MessageComposerUrlPreviewViewModel";
import { UrlPreviewApi } from "../modules/UrlPreviewApi";
import SendMessageComposer from "../components/views/rooms/SendMessageComposer";
import FileDropTarget from "../components/structures/FileDropTarget";
import { addTextToComposer } from "../components/views/rooms/__mocks__/composer";
import { doMaybeLocalRoomAction } from "../utils/local-room";
import { BlurhashEncoder } from "../BlurhashEncoder";
import { CIRQLE_BRAND } from "./CirqleFeatures";
import { ROOM_FEATURES_EVENT } from "./CirqleDelivery";

vi.mock("../utils/local-room", () => ({ doMaybeLocalRoomAction: vi.fn() }));
vi.mock("../BlurhashEncoder", () => ({ BlurhashEncoder: { instance: { getBlurhash: vi.fn() } } }));
// The test DOM draws no canvas: a picture gets a ready thumbnail
vi.mock("../utils/image-media", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../utils/image-media")>()),
    createThumbnail: vi.fn(async () => ({
        info: { w: 800, h: 600, thumbnail_info: { w: 800, h: 600, size: 3 } },
        thumbnail: new Blob(["png"]),
    })),
}));

const ROOM = "!chat:server";
const THREAD: IEventRelation = { rel_type: "m.thread", event_id: "$thread" };
const STORED = "mx_cider_state_" + ROOM;
const photo = (): File => new File(["png"], "photo.png", { type: "image/png" });
const pdf = (name = "guide.pdf"): File => new File(["pdf"], name, { type: "application/pdf" });
const song = (): File => new File(["mp3"], "song.mp3", { type: "audio/mpeg" });

const plain = (text: string): object => ({ type: "plain", text });
const pill = (text: string, resourceId: string): object => ({ type: "user-pill", text, resourceId });

describe("CIRQLE captions", () => {
    let client: MatrixClient;
    let room: Room;
    let urlPreviewVm: MessageComposerUrlPreviewViewModel;

    const state = (type: string, content: object): MatrixEvent =>
        new MatrixEvent({ type, state_key: "", event_id: "$" + type, room_id: ROOM, sender: "@bot:server", content });

    /** What the chat's input holds before it is shown, as Element stores a draft. */
    const draft = (...parts: object[]): void => localStorage.setItem(STORED, JSON.stringify({ parts }));

    /** The chat as Element shows it: the input with its upload context, and a drop target. */
    const chat = (relation?: IEventRelation, replyToEvent?: MatrixEvent): ReturnType<typeof render> =>
        render(
            <MatrixClientContext.Provider value={client}>
                <ScopedRoomContextProvider
                    {...getRoomContext(room, {
                        timelineRenderingType: relation ? TimelineRenderingType.Thread : TimelineRenderingType.Room,
                        replyToEvent,
                    })}
                >
                    <RoomUploadContextProvider threadRelation={relation}>
                        <div data-testid="timeline">
                            <FileDropTarget parent={document.body} />
                        </div>
                        <SendMessageComposer
                            room={room}
                            relation={relation}
                            replyToEvent={replyToEvent}
                            toggleStickerPickerOpen={vi.fn()}
                            urlPreviewVm={urlPreviewVm}
                        />
                    </RoomUploadContextProvider>
                </ScopedRoomContextProvider>
            </MatrixClientContext.Provider>,
            {
                wrapper: ({ children }) => (
                    <SDKContext.Provider value={SDKContextClass.instance}>{children}</SDKContext.Provider>
                ),
            },
        );

    const input = (view: ReturnType<typeof render>): HTMLElement =>
        within(view.container).getByTestId("basicmessagecomposer");

    const paste = (view: ReturnType<typeof render>, ...files: File[]): void => {
        fireEvent.paste(input(view), { clipboardData: { types: ["Files"], files, getData: () => "" } });
    };

    const caption = async (): Promise<HTMLElement> => screen.findByRole("textbox", { name: "Add a caption" });

    const send = async (): Promise<void> => {
        fireEvent.click(await screen.findByRole("button", { name: "Send" }));
    };

    const sent = (): Record<string, any>[] => vi.mocked(client.sendMessage).mock.calls.map((call) => call[2] as any);

    beforeEach(() => {
        SdkConfig.put({ brand: CIRQLE_BRAND });
        localStorage.clear();
        client = stubClient();
        room = new Room(ROOM, client, client.getSafeUserId());
        room.currentState.setStateEvents([
            state("m.bridge", { protocol: { id: "whatsapp" } }),
            state(ROOM_FEATURES_EVENT, { file: { "m.file": { caption: 2 }, "m.audio": { caption: -1 } } }),
        ]);
        vi.spyOn(room, "maySendMessage").mockReturnValue(true);
        vi.mocked(client.getRoom).mockReturnValue(room);
        vi.mocked(client.getMediaConfig).mockResolvedValue({});
        vi.mocked(client.uploadContent).mockResolvedValue({ content_uri: "mxc://server/file" });
        vi.mocked(client.sendMessage).mockResolvedValue({ event_id: "$sent" });
        vi.mocked(doMaybeLocalRoomAction).mockImplementation((roomId, fn) => fn(roomId));
        vi.mocked(BlurhashEncoder.instance.getBlurhash).mockResolvedValue("blurhash");
        // Images load at once, as in ContentMessages.test.ts
        Object.defineProperty(global.Image.prototype, "src", {
            configurable: true,
            set() {
                window.setTimeout(() => this.onload());
            },
        });
        Object.defineProperty(global.Image.prototype, "width", { configurable: true, get: () => 800 });
        Object.defineProperty(global.Image.prototype, "height", { configurable: true, get: () => 600 });
        window.mxSdkContext = SDKContextClass.instance;
        urlPreviewVm = new MessageComposerUrlPreviewViewModel({
            client,
            visible: false,
            showTooltips: false,
            moduleUrlPreviewApi: new UrlPreviewApi(),
        });
        draft(plain("Hi "), pill("Anna", "@anna:server"), plain(", **see** the guide"));
    });

    afterEach(() => {
        Modal.forceCloseAllModals();
        vi.restoreAllMocks();
        SdkConfig.reset();
    });

    it("sends a pasted picture with the typed text as one m.image event and empties the input", async () => {
        const view = chat();
        expect(input(view)).toHaveTextContent("Hi Anna, **see** the guide");
        paste(view, photo());
        expect(await caption()).toHaveTextContent("Hi Anna, **see** the guide");
        await send();
        await waitFor(() => expect(sent()).toHaveLength(1));
        expect(sent()[0]).toMatchObject({
            "msgtype": "m.image",
            "body": "Hi Anna, **see** the guide",
            "filename": "photo.png",
            "format": "org.matrix.custom.html",
            "m.mentions": { user_ids: ["@anna:server"] },
        });
        expect(sent()[0].formatted_body).toContain("<strong>see</strong>");
        expect(sent()[0].formatted_body).toContain("https://matrix.to/#/@anna:server");
        await waitFor(() => expect(input(view)).toHaveTextContent(""));
        expect(localStorage.getItem(STORED)).toBeNull();
    });

    it("takes the caption the same way from the file chooser and from a drop", async () => {
        const view = chat();
        const chooser = view.container.querySelector<HTMLInputElement>('input[type="file"]')!;
        fireEvent.change(chooser, { target: { files: [pdf()] } });
        expect(await caption()).toHaveTextContent("Hi Anna, **see** the guide");
        Modal.forceCloseAllModals();

        fireEvent.dragEnter(document.body, { dataTransfer: { types: ["Files"] } });
        fireEvent.drop(document.body, { dataTransfer: { types: ["Files"], files: [pdf()] } });
        expect(await caption()).toHaveTextContent("Hi Anna, **see** the guide");
        await send();
        await waitFor(() => expect(sent()).toHaveLength(1));
        expect(sent()[0]).toMatchObject({
            msgtype: "m.file",
            body: "Hi Anna, **see** the guide",
            filename: "guide.pdf",
        });
    });

    it("sends with Enter in the caption, keeping only the mentions whose pills are left", async () => {
        draft(plain("Annabelle has the file. "), pill("Anna", "@anna:server"), plain(", please confirm."));
        const view = chat();
        paste(view, pdf());
        const field = await caption();
        act(() => {
            document.getSelection()!.selectAllChildren(field);
        });
        await addTextToComposer(screen.getByRole("dialog"), "Annabelle has the file.");
        expect(field).toHaveTextContent("Annabelle has the file.");
        fireEvent.keyDown(field, { key: "Enter" });
        await waitFor(() => expect(sent()).toHaveLength(1));
        expect(sent()[0].body).toBe("Annabelle has the file.");
        expect(sent()[0]["m.mentions"]).toEqual({});
        expect(sent()[0].formatted_body ?? "").not.toContain("matrix.to");
        await waitFor(() => expect(input(view)).toHaveTextContent(""));
    });

    it("puts the caption edited in the window back in the input after a failed upload", async () => {
        vi.mocked(client.uploadContent).mockRejectedValueOnce(new Error("offline"));
        const view = chat();
        paste(view, pdf("a.pdf"));
        await caption();
        await addTextToComposer(screen.getByRole("dialog"), " edited in the window");
        await send();
        await screen.findByText("Upload Failed");
        Modal.forceCloseAllModals();
        expect(sent()).toHaveLength(0);
        await waitFor(() => expect(input(view)).toHaveTextContent("Hi Anna, **see** the guide edited in the window"));
        expect(within(input(view)).getByText("Anna")).toHaveClass("mx_Pill");

        paste(view, pdf("b.pdf"));
        expect(await caption()).toHaveTextContent("Hi Anna, **see** the guide edited in the window");
        await send();
        await waitFor(() => expect(sent()).toHaveLength(1));
        expect(sent()[0]).toMatchObject({
            "body": "Hi Anna, **see** the guide edited in the window",
            "filename": "b.pdf",
            "m.mentions": { user_ids: ["@anna:server"] },
        });
        await waitFor(() => expect(input(view)).toHaveTextContent(""));
    });

    it("puts a caption typed only in the window in the empty input when the file is refused as too large", async () => {
        localStorage.clear();
        vi.mocked(client.uploadContent).mockRejectedValueOnce(new HTTPError("too large", 413));
        const view = chat();
        paste(view, pdf());
        await caption();
        await addTextToComposer(screen.getByRole("dialog"), "Typed only in the window");
        await send();
        await screen.findByText("Upload Failed");
        Modal.forceCloseAllModals();
        expect(sent()).toHaveLength(0);
        await waitFor(() => expect(input(view)).toHaveTextContent("Typed only in the window"));
    });

    it.each([
        ["the input's text", undefined, "Hi Anna, **see** the guide edited in the window"],
        ["an empty input", "", " edited in the window"],
    ])("puts a caption edited in the window in %s when the window is closed", async (_, stored, expected) => {
        if (stored === "") localStorage.clear();
        const view = chat();
        paste(view, pdf());
        await caption();
        await addTextToComposer(screen.getByRole("dialog"), " edited in the window");
        fireEvent.click(screen.getByRole("button", { name: "Close dialog" }));
        await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
        expect(sent()).toHaveLength(0);
        await waitFor(() => expect(input(view)).toHaveTextContent(expected.trim()));
    });

    it("leaves an input changed during the upload as it is when the file fails", async () => {
        let fail!: () => void;
        vi.mocked(client.uploadContent).mockImplementationOnce(
            () => new Promise((_, reject) => (fail = () => reject(new Error("offline")))),
        );
        const view = chat();
        paste(view, pdf());
        await caption();
        await addTextToComposer(screen.getByRole("dialog"), " edited in the window");
        await send();
        await waitFor(() => expect(fail).toBeDefined());
        await addTextToComposer(view.container, " and more");
        await act(async () => fail());
        await screen.findByText("Upload Failed");
        expect(input(view)).toHaveTextContent("Hi Anna, **see** the guide and more");
    });

    it("empties the input once the file's event is made, even if sending it fails", async () => {
        vi.mocked(client.sendMessage).mockRejectedValueOnce(new Error("offline"));
        const view = chat();
        paste(view, pdf());
        await send();
        await waitFor(() => expect(sent()).toHaveLength(1));
        await waitFor(() => expect(input(view)).toHaveTextContent(""));
    });

    it("asks the open input for its text when the upload starts inside a dispatch (a widget's snapshot)", async () => {
        const view = chat();
        paste(view, pdf());
        await caption();
        Modal.forceCloseAllModals();
        await addTextToComposer(view.container, " and the latest");
        const token = defaultDispatcher.register((payload) => {
            if (payload.action !== "qa_snapshot") return;
            void ContentMessages.sharedInstance().sendContentListToRoom([pdf()], ROOM, undefined, undefined, client);
        });
        defaultDispatcher.dispatch({ action: "qa_snapshot" }, true);
        expect(await caption()).toHaveTextContent("Hi Anna, **see** the guide and the latest");
        defaultDispatcher.unregister(token);
    });

    it("clears the sent text when the chat was left and opened again before the file went", async () => {
        let release!: () => void;
        vi.mocked(client.uploadContent).mockImplementationOnce(
            () => new Promise((resolve) => (release = () => resolve({ content_uri: "mxc://server/file" }))),
        );
        const first = chat();
        paste(first, pdf());
        await send();
        await waitFor(() => expect(release).toBeDefined());
        first.unmount();
        expect(localStorage.getItem(STORED)).toContain("Anna");

        const again = chat();
        expect(input(again)).toHaveTextContent("Hi Anna, **see** the guide");
        await act(async () => release());
        await waitFor(() => expect(sent()).toHaveLength(1));
        await waitFor(() => expect(input(again)).toHaveTextContent(""));
        again.unmount();
        expect(localStorage.getItem(STORED)).toBeNull();
    });

    it("clears the stored draft of a chat that is not open when its file goes", async () => {
        let release!: () => void;
        vi.mocked(client.uploadContent).mockImplementationOnce(
            () => new Promise((resolve) => (release = () => resolve({ content_uri: "mxc://server/file" }))),
        );
        const view = chat();
        paste(view, pdf());
        await send();
        await waitFor(() => expect(release).toBeDefined());
        view.unmount();
        await act(async () => release());
        await waitFor(() => expect(sent()).toHaveLength(1));
        expect(localStorage.getItem(STORED)).toBeNull();
    });

    it("keeps a reply chosen while the file was going, clearing only the sent text", async () => {
        let release!: () => void;
        vi.mocked(client.uploadContent).mockImplementationOnce(
            () => new Promise((resolve) => (release = () => resolve({ content_uri: "mxc://server/file" }))),
        );
        const first = chat();
        paste(first, pdf());
        await send();
        await waitFor(() => expect(release).toBeDefined());
        first.unmount();
        const reply = new MatrixEvent({
            type: "m.room.message",
            event_id: "$reply",
            room_id: ROOM,
            sender: "@anna:server",
        });
        chat(undefined, reply).unmount();
        expect(JSON.parse(localStorage.getItem(STORED)!).replyEventId).toBe("$reply");
        await act(async () => release());
        await waitFor(() => expect(sent()).toHaveLength(1));
        expect(JSON.parse(localStorage.getItem(STORED)!)).toEqual({ parts: [], replyEventId: "$reply" });
    });

    it("keeps what was typed in the input while the file was going", async () => {
        let release!: () => void;
        vi.mocked(client.uploadContent).mockImplementationOnce(
            () => new Promise((resolve) => (release = () => resolve({ content_uri: "mxc://server/file" }))),
        );
        const view = chat();
        paste(view, pdf());
        await send();
        await waitFor(() => expect(release).toBeDefined());
        await addTextToComposer(view.container, " and more");
        await act(async () => release());
        await waitFor(() => expect(sent()).toHaveLength(1));
        expect(input(view)).toHaveTextContent("Hi Anna, **see** the guide and more");
        expect(localStorage.getItem(STORED)).toContain("and more");
    });

    it("takes the caption from a thread's input, not the main timeline's", async () => {
        const view = chat(THREAD);
        await addTextToComposer(view.container, "In the thread");
        paste(view, pdf());
        expect(await caption()).toHaveTextContent("In the thread");
        await send();
        await waitFor(() => expect(sent()).toHaveLength(1));
        expect(sent()[0].body).toBe("In the thread");
        expect(localStorage.getItem(STORED)).toContain("Anna");
    });

    it("sends the file as before and keeps the input when the caption is emptied", async () => {
        const view = chat();
        paste(view, pdf());
        const field = await caption();
        act(() => {
            document.getSelection()!.selectAllChildren(field);
        });
        fireEvent.keyDown(field, { key: "Backspace" });
        await addTextToComposer(screen.getByRole("dialog"), " ");
        await send();
        await waitFor(() => expect(sent()).toHaveLength(1));
        expect(sent()[0].body).toBe("guide.pdf");
        expect(sent()[0]).not.toHaveProperty("filename");
        expect(input(view)).toHaveTextContent("Hi Anna, **see** the guide");
    });

    it("gives only the first of several files a caption", async () => {
        const view = chat();
        paste(view, pdf("a.pdf"), pdf("b.pdf"));
        expect(await caption()).toHaveTextContent("Hi Anna");
        await send();
        await waitFor(() => expect(screen.queryByRole("textbox", { name: "Add a caption" })).toBeNull());
        fireEvent.click(await screen.findByRole("button", { name: "Upload" }));
        await waitFor(() => expect(sent()).toHaveLength(2));
        expect(sent().map((c) => c.body)).toEqual(["Hi Anna, **see** the guide", "b.pdf"]);
    });

    it.each([
        ["audio, where WhatsApp drops a caption", song, () => {}],
        [
            "Telegram",
            pdf,
            () => room.currentState.setStateEvents([state("m.bridge", { protocol: { id: "telegram" } })]),
        ],
        ["stock Element", pdf, () => SdkConfig.put({ brand: "Element" })],
    ])("keeps Element's Upload window for %s", async (_, file, setUp) => {
        setUp();
        const view = chat();
        paste(view, file());
        expect(await screen.findByRole("button", { name: "Upload" })).toBeInTheDocument();
        expect(screen.queryByRole("textbox", { name: "Add a caption" })).toBeNull();
    });
});
