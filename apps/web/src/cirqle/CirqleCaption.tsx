/*
Copyright 2026 CIRQLE.

SPDX-License-Identifier: AGPL-3.0-only
*/

// A file goes to WhatsApp with a caption: one message, not the file and then
// the text. The window that confirms a file has "Add a caption" with what was
// typed in the chat's input (the main timeline's or a thread's, whichever the
// file comes from). The caption is the event's body beside the file name
// (Matrix media captions, MSC2530); the bridge sends it as the WhatsApp
// caption. It is built with the input's own editor model, so formatting and
// mentions stay even when the caption is changed in the window. The input
// empties once the file is sent; a caption whose file did not go is offered
// again with the next file. Only the first of several files gets one, only in
// WhatsApp chats, and only for kinds of file WhatsApp keeps a caption on (the
// bridge's room features; it drops one on audio).

import React, { type JSX, type KeyboardEvent, useLayoutEffect, useRef } from "react";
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
import { parsePlainTextMessage } from "../editor/deserialize";
import { type Part } from "../editor/parts";
import { isCirqleMessenger } from "./CirqleFeatures";
import { roomFeatures } from "./CirqleDelivery";
import { networkOf } from "./CirqleInboxes";

/** A chat's input as the upload sees it. */
export interface CirqleCaptionDraft {
    /** The room, plus the thread for a thread's input. */
    key(): string;
    model: EditorModel;
    /** The input's own message builder (SendMessageComposer's createMessageContent). */
    content(sender: string, model: EditorModel, replyToEvent: MatrixEvent | undefined, relation: undefined): object;
    clear(): void;
}

/** The caption's part of the file's event. */
export interface CirqleCaption {
    "body": string;
    "format"?: string;
    "formatted_body"?: string;
    "m.mentions"?: IMentions;
}

interface Taken {
    key: string;
    text: string;
    draft?: CirqleCaptionDraft;
    /** The input as it was when its text went to the window. */
    typed?: string;
}

const drafts = new Set<CirqleCaptionDraft>();
const unsent = new Map<string, string>();
const taken = new WeakMap<CirqleCaption, Taken>();

export function cirqleDraftKey(roomId: string, relation: IEventRelation | undefined): string {
    return relation?.rel_type === THREAD_RELATION_TYPE.name ? roomId + " " + relation.event_id : roomId;
}

/** The input registers itself; the returned function lets it go. */
export function addCirqleCaptionDraft(draft: CirqleCaptionDraft): () => void {
    drafts.add(draft);
    return () => drafts.delete(draft);
}

function draftFor(key: string): CirqleCaptionDraft | undefined {
    return [...drafts].reverse().find((draft) => draft.key() === key);
}

function textOf(model: EditorModel): string {
    return model.parts.map((part) => part.text).join("");
}

function msgtypeOf(file: File): string {
    const kind = file.type.split("/")[0];
    if (kind === "image") return MsgType.Image;
    if (kind === "video") return MsgType.Video;
    if (kind === "audio") return MsgType.Audio;
    return MsgType.File;
}

/** The caption the window starts with, or undefined when this file gets none. */
export function cirqleCaptionFor(
    room: Room | null,
    relation: IEventRelation | undefined,
    file: File,
    index: number,
): string | undefined {
    if (!isCirqleMessenger() || !room || index > 0 || networkOf(room) !== "whatsapp") return undefined;
    const caption = roomFeatures(room)?.file?.[msgtypeOf(file)]?.caption;
    if (caption !== undefined && caption < 1) return undefined;
    const key = cirqleDraftKey(room.roomId, relation);
    const draft = draftFor(key);
    return unsent.get(key) ?? (draft ? textOf(draft.model) : "");
}

/**
 * The caption as an editor model: the text from the window, with the input's
 * mentions kept wherever their names are still in it.
 */
function captionModel(model: EditorModel, text: string): EditorModel {
    const pc = model.partCreator;
    const parts: Part[] = [];
    const addText = (plain: string): void => {
        if (plain) parts.push(...parsePlainTextMessage(plain, pc, {}));
    };
    let at = 0;
    for (const part of model.parts) {
        if (!part.type.endsWith("pill")) continue;
        const found = text.indexOf(part.text, at);
        if (found < 0) continue;
        const pill = pc.deserializePart(part.serialize());
        if (!pill) continue;
        addText(text.slice(at, found));
        parts.push(pill);
        at = found + part.text.length;
    }
    addText(text.slice(at));
    return new EditorModel(parts, pc);
}

/** The caption's part of the file's event; undefined without a caption field or when it was emptied. */
export function takeCirqleCaption(
    client: MatrixClient,
    roomId: string,
    relation: IEventRelation | undefined,
    text: string | undefined,
    replyToEvent: MatrixEvent | undefined,
): CirqleCaption | undefined {
    if (text === undefined) return undefined;
    const key = cirqleDraftKey(roomId, relation);
    unsent.delete(key);
    if (!text.trim()) return undefined;
    const draft = draftFor(key);
    let caption: CirqleCaption = { body: text };
    if (draft) {
        const model = captionModel(draft.model, text);
        const content = draft.content(client.getSafeUserId(), model, replyToEvent, undefined) as CirqleCaption;
        caption = {
            "body": content.body,
            "format": content.format,
            "formatted_body": content.formatted_body,
            "m.mentions": content["m.mentions"],
        };
    }
    taken.set(caption, { key, text, draft, typed: draft && JSON.stringify(draft.model.serializeParts()) });
    return caption;
}

/** The file went with its caption: its input empties, unless something new was typed meanwhile. */
export function cirqleCaptionSent(caption: CirqleCaption | undefined): void {
    const { draft, typed } = (caption && taken.get(caption)) || {};
    if (draft && drafts.has(draft) && JSON.stringify(draft.model.serializeParts()) === typed) draft.clear();
}

/** The file did not go: its caption is offered again with the next file from that input. */
export function cirqleCaptionFailed(caption: CirqleCaption | undefined): void {
    const failed = caption && taken.get(caption);
    if (failed) unsent.set(failed.key, failed.text);
}

/** "Add a caption" under the file in the window, as tall as its text; Enter sends, Shift+Enter starts a new line. */
export function CirqleCaptionField({
    value,
    onChange,
    onSend,
}: {
    value: string;
    onChange: (value: string) => void;
    onSend: () => void;
}): JSX.Element {
    const field = useRef<HTMLTextAreaElement>(null);
    useLayoutEffect(() => {
        const fit = (): void => {
            const element = field.current;
            if (!element) return;
            element.style.height = "auto";
            element.style.height = element.scrollHeight + 2 + "px";
        };
        fit();
        window.addEventListener("resize", fit);
        return () => window.removeEventListener("resize", fit);
    }, [value]);
    const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>): void => {
        if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
        event.preventDefault();
        onSend();
    };
    return (
        <textarea
            ref={field}
            className="cirqle_CaptionField"
            aria-label="Add a caption"
            placeholder="Add a caption"
            rows={1}
            value={value}
            autoFocus
            onChange={(event) => onChange(event.target.value)}
            onKeyDown={onKeyDown}
        />
    );
}
