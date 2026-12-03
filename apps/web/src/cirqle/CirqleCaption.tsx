/*
Copyright 2026 CIRQLE.

SPDX-License-Identifier: AGPL-3.0-only
*/

// A file goes to WhatsApp with a caption: one message, not the file and then
// the text. The window that confirms a file has "Add a caption": Element's own
// editor on a copy of the chat input's draft (the main timeline's or a
// thread's, whichever the file comes from), so mentions stay pills. The draft
// is the input's stored editor state, which open inputs write on request as
// they do before the page unloads. The caption is the event's body beside the file name
// (Matrix media captions, MSC2530); the bridge sends it as the WhatsApp
// caption. The input is not touched until the file is sent; then its draft is
// cleared as after a sent message, unless it was changed meanwhile. A file that
// failed can be sent again with its caption as the window left it. Only the
// first of several files gets a caption, only in WhatsApp chats, and only for
// kinds of file WhatsApp keeps a caption on (the bridge's room features; it
// drops one on audio).

import React, { type JSX, type KeyboardEvent, useRef } from "react";
import {
    type IEventRelation,
    type IMentions,
    type MatrixClient,
    type MatrixEvent,
    MsgType,
    type Room,
    THREAD_RELATION_TYPE,
} from "matrix-js-sdk/src/matrix";

import EditorModel from "../editor/model";
import { CommandPartCreator, type SerializedPart } from "../editor/parts";
import BasicMessageComposer from "../components/views/rooms/BasicMessageComposer";
import { createMessageContent, EDITOR_STATE_STORAGE_PREFIX } from "../components/views/rooms/SendMessageComposer";
import { getKeyBindingsManager } from "../KeyBindingsManager";
import { KeyBindingAction } from "../accessibility/KeyboardShortcuts";
import dis from "../dispatcher/dispatcher";
import Modal from "../Modal";
import QuestionDialog from "../components/views/dialogs/QuestionDialog";
import { _t } from "../languageHandler";
import { isCirqleMessenger } from "./CirqleFeatures";
import { roomFeatures } from "./CirqleDelivery";
import { networkOf } from "./CirqleInboxes";

/** A window event: open inputs store their drafts, as before the page unloads. */
export const CIRQLE_SAVE_DRAFTS = "cirqle_save_drafts";

/** Dispatched with the input's storage key when its draft went as a caption. */
export const CIRQLE_DRAFT_SENT = "cirqle_draft_sent";

/** The input's draft, as the window opened with it. */
export interface CirqleCaptionDraft {
    room: Room;
    threadId?: string;
    /** SendMessageComposer's storage key for the input. */
    key: string;
    /** The input's parts, serialized, when the window opened. */
    parts: string;
    /** The caption: a copy of the draft that the window edits. */
    model: EditorModel;
}

/** A caption that goes with a file. */
export interface CirqleCaption {
    content: {
        "body": string;
        "format"?: string;
        "formatted_body"?: string;
        "m.mentions"?: IMentions;
    };
    /** The file went: its input's draft is cleared if it is still what the caption came from. */
    sent(): void;
    /** The file did not go: Element's upload error, with Retry sending it again with this caption. */
    failed(description: string, retry: () => void): void;
}

function msgtypeOf(file: File): string {
    const kind = file.type.split("/")[0];
    if (kind === "image") return MsgType.Image;
    if (kind === "video") return MsgType.Video;
    if (kind === "audio") return MsgType.Audio;
    return MsgType.File;
}

/** The input's parts as stored, after open inputs stored what they show. */
function storedParts(key: string): string {
    window.dispatchEvent(new Event(CIRQLE_SAVE_DRAFTS));
    return JSON.stringify(JSON.parse(localStorage.getItem(key) ?? "{}").parts ?? []);
}

/** The draft for the window's caption field, or undefined when this file gets none. */
export function cirqleCaptionDraft(
    room: Room | null,
    relation: IEventRelation | undefined,
    file: File,
    index: number,
): CirqleCaptionDraft | undefined {
    if (!isCirqleMessenger() || !room || index > 0 || networkOf(room) !== "whatsapp") return undefined;
    const caption = roomFeatures(room)?.file?.[msgtypeOf(file)]?.caption;
    if (caption !== undefined && caption < 1) return undefined;
    const threadId = relation?.rel_type === THREAD_RELATION_TYPE.name ? relation.event_id : undefined;
    const key = EDITOR_STATE_STORAGE_PREFIX + room.roomId + (threadId ? `_${threadId}` : "");
    const parts = storedParts(key);
    const partCreator = new CommandPartCreator(room, room.client);
    const model = new EditorModel(
        JSON.parse(parts).map((part: SerializedPart) => partCreator.deserializePart(part)),
        partCreator,
    );
    return { room, threadId, key, parts, model };
}

/** The caption as the window left it, built as the input builds a message; undefined when it is empty. */
export function cirqleCaption(
    draft: CirqleCaptionDraft | undefined,
    client: MatrixClient,
    replyToEvent: MatrixEvent | undefined,
): CirqleCaption | undefined {
    if (!draft) return undefined;
    const message: CirqleCaption["content"] = createMessageContent(
        client.getSafeUserId(),
        draft.model,
        replyToEvent,
        undefined,
    );
    if (!message.body.trim()) return undefined;
    return {
        content: {
            "body": message.body,
            "format": message.format,
            "formatted_body": message.formatted_body,
            "m.mentions": message["m.mentions"],
        },
        sent: () => {
            if (storedParts(draft.key) !== draft.parts) return;
            localStorage.removeItem(draft.key);
            dis.dispatch({ action: CIRQLE_DRAFT_SENT, key: draft.key }, true);
        },
        failed: (description, retry) => {
            const { finished } = Modal.createDialog(QuestionDialog, {
                title: _t("upload_failed_title"),
                description,
                button: _t("action|retry"),
                cancelButton: _t("action|close"),
            });
            void finished.then(([again]) => again && retry());
        },
    };
}

/** "Add a caption" under the file in the window; Enter sends, as in the input. */
export function CirqleCaptionField({ draft, onSend }: { draft: CirqleCaptionDraft; onSend: () => void }): JSX.Element {
    const editor = useRef<BasicMessageComposer>(null);
    const onKeyDown = (event: KeyboardEvent): void => {
        if (editor.current?.isComposing(event)) return;
        if (getKeyBindingsManager().getMessageComposerAction(event) !== KeyBindingAction.SendMessage) return;
        event.preventDefault();
        onSend();
    };
    return (
        <div className="cirqle_CaptionField" onKeyDown={onKeyDown}>
            <BasicMessageComposer
                ref={editor}
                model={draft.model}
                room={draft.room}
                threadId={draft.threadId}
                label="Add a caption"
                placeholder="Add a caption"
            />
        </div>
    );
}
