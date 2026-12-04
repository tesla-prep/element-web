/*
Copyright 2026 CIRQLE.

SPDX-License-Identifier: AGPL-3.0-only
*/

// A file goes to WhatsApp with a caption: one message, not the file and then
// the text. The window that confirms a file has "Add a caption": Element's own
// editor on a copy of the chat input's draft (the main timeline's or a
// thread's, whichever the file comes from), so mentions stay pills. The draft
// is the input's stored editor state, which the open input stores on request
// through Element's dispatcher. The caption is the event's body beside the file name
// (Matrix media captions, MSC2530); the bridge sends it as the WhatsApp
// caption. The input is not touched until the file's event is made: from then
// on Element's own queue holds the text (sent, or not sent with its Resend), so
// the input's text is cleared as after a sent message. If the file fails before
// that (its upload failed or was refused), or its window is closed, the caption
// as the window left it goes back to the input. Either way an input changed meanwhile is left as it
// is. Only the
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
import { isCirqleMessenger } from "./CirqleFeatures";
import { roomFeatures } from "./CirqleDelivery";
import { networkOf } from "./CirqleInboxes";

/**
 * Dispatched with an input's storage key: the open input with that key stores
 * its draft, after replacing its text with `parts` when they are given.
 */
export const CIRQLE_DRAFT = "cirqle_draft";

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
    /** The file's event is made: Element's queue holds the caption, and the input's text is cleared. */
    sent(): void;
    /** The file did not go (its window was closed, or it failed before its event): the caption goes back to the input. */
    failed(): void;
}

function msgtypeOf(file: File): string {
    const kind = file.type.split("/")[0];
    if (kind === "image") return MsgType.Image;
    if (kind === "video") return MsgType.Video;
    if (kind === "audio") return MsgType.Audio;
    return MsgType.File;
}

/** The input's stored draft, once the open input with this key stored what it shows. */
function storedDraft(key: string): { parts?: SerializedPart[]; replyEventId?: string } {
    dis.dispatch({ action: CIRQLE_DRAFT, key }, true);
    return JSON.parse(localStorage.getItem(key) ?? "{}");
}

/** Puts `parts` in the input, if it still holds the text the caption came from, or nothing. */
function replaceText(draft: CirqleCaptionDraft, parts: SerializedPart[]): void {
    const { parts: stored, ...rest } = storedDraft(draft.key);
    const text = JSON.stringify(stored ?? []);
    if (text !== draft.parts && text !== "[]") return;
    // Only the text changes: a reply chosen meanwhile stays
    if (parts.length || rest.replyEventId) localStorage.setItem(draft.key, JSON.stringify({ ...rest, parts }));
    else localStorage.removeItem(draft.key);
    dis.dispatch({ action: CIRQLE_DRAFT, key: draft.key, parts }, true);
}

/** The draft for the window's caption field, or undefined when this file gets none. */
export async function cirqleCaptionDraft(
    room: Room | null,
    relation: IEventRelation | undefined,
    file: File,
    index: number,
): Promise<CirqleCaptionDraft | undefined> {
    if (!isCirqleMessenger() || !room || index > 0 || networkOf(room) !== "whatsapp") return undefined;
    const caption = roomFeatures(room)?.file?.[msgtypeOf(file)]?.caption;
    if (caption !== undefined && caption < 1) return undefined;
    const threadId = relation?.rel_type === THREAD_RELATION_TYPE.name ? relation.event_id : undefined;
    const key = EDITOR_STATE_STORAGE_PREFIX + room.roomId + (threadId ? `_${threadId}` : "");
    // A widget's snapshot uploads from inside a dispatch, where no other can start: ask the input after it
    if (dis.isDispatching()) await Promise.resolve();
    const parts = JSON.stringify(storedDraft(key).parts ?? []);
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
        sent: () => replaceText(draft, []),
        failed: () => replaceText(draft, draft.model.serializeParts()),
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
