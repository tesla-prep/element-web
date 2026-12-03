/*
Copyright 2026 CIRQLE.

SPDX-License-Identifier: AGPL-3.0-only
*/

// A file goes with a caption, as in WhatsApp: one message, not the file and
// then the text. The window that confirms a file has "Add a caption" with what
// was typed in the chat's input. The caption is the event's body beside the file name (Matrix media captions,
// MSC2530); the bridges send it as the WhatsApp or Telegram caption. The input
// empties once the file is sent, so a failed upload loses no text. Only the
// first of several files gets one, and only where the network keeps a caption
// for that kind of file (the bridge's room features; WhatsApp drops one on audio).

import React, { type JSX, type KeyboardEvent, useLayoutEffect, useRef } from "react";
import { type IMentions, type MatrixEvent, MsgType, type Room } from "matrix-js-sdk/src/matrix";

import type EditorModel from "../editor/model";
import { htmlSerializeFromMdIfNeeded } from "../editor/serialize";
import SettingsStore from "../settings/SettingsStore";
import { attachMentions } from "../utils/messages";
import { isCirqleMessenger } from "./CirqleFeatures";
import { roomFeatures } from "./CirqleDelivery";

/** The chat's input as the upload sees it: its text, the message it would send, and a way to empty it. */
export interface CirqleCaptionDraft {
    model: EditorModel;
    content(replyToEvent: MatrixEvent | undefined): Record<string, any>;
    clear(): void;
}

export interface CirqleCaption {
    "body": string;
    "format"?: string;
    "formatted_body"?: string;
    "m.mentions"?: IMentions;
}

const drafts = new Map<string, CirqleCaptionDraft>();
/** What the input held when its text went to a caption. */
const typedFor = new WeakMap<CirqleCaption, string>();

/** The chat's input registers itself; the returned function lets it go. */
export function setCirqleCaptionDraft(roomId: string, draft: CirqleCaptionDraft): () => void {
    drafts.set(roomId, draft);
    return () => {
        if (drafts.get(roomId) === draft) drafts.delete(roomId);
    };
}

function msgtypeOf(file: File): string {
    const kind = file.type.split("/")[0];
    if (kind === "image") return MsgType.Image;
    if (kind === "video") return MsgType.Video;
    if (kind === "audio") return MsgType.Audio;
    return MsgType.File;
}

function draftText(draft: CirqleCaptionDraft | undefined): string {
    return draft?.model.parts.map((part) => part.text).join("") ?? "";
}

/** The caption the window starts with, or undefined when this file gets none. */
export function cirqleCaptionFor(room: Room | null, file: File, index: number): string | undefined {
    if (!isCirqleMessenger() || !room || index > 0) return undefined;
    const files = room && roomFeatures(room)?.file;
    if (files && !((files[msgtypeOf(file)]?.caption ?? 0) >= 1)) return undefined;
    return draftText(drafts.get(room.roomId));
}

/**
 * The caption's part of the file's event, or undefined when the field was
 * emptied. The text as it was typed keeps its formatting and mentions; changed
 * in the window, it is read as Markdown.
 */
export function takeCirqleCaption(
    roomId: string,
    text: string,
    sender: string,
    replyToEvent: MatrixEvent | undefined,
): CirqleCaption | undefined {
    const draft = drafts.get(roomId);
    const typed = draftText(draft);
    let caption: CirqleCaption | undefined;
    if (draft && typed && text === typed) {
        const { body, format, formatted_body, "m.mentions": mentions } = draft.content(replyToEvent);
        caption = { body, format, formatted_body, "m.mentions": mentions };
    } else if (text.trim()) {
        caption = { body: text };
        const html = SettingsStore.getValue("MessageComposerInput.useMarkdown")
            ? htmlSerializeFromMdIfNeeded(text)
            : undefined;
        if (html) Object.assign(caption, { format: "org.matrix.custom.html", formatted_body: html });
        attachMentions(sender, caption, null, replyToEvent);
    }
    if (caption && typed) typedFor.set(caption, typed);
    return caption;
}

/** The file went with its caption: the input empties, unless something new was typed meanwhile. */
export function cirqleCaptionSent(roomId: string, caption: CirqleCaption | undefined): void {
    const draft = drafts.get(roomId);
    const typed = caption && typedFor.get(caption);
    if (draft && typed && draftText(draft) === typed) draft.clear();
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
        const element = field.current;
        if (!element) return;
        element.style.height = "auto";
        element.style.height = element.scrollHeight + 2 + "px";
    }, [value]);
    const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>): void => {
        if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
        event.preventDefault();
        onSend();
    };
    return (
        <textarea
            className="cirqle_CaptionField"
            aria-label="Add a caption"
            placeholder="Add a caption"
            ref={field}
            rows={1}
            value={value}
            autoFocus
            onChange={(event) => onChange(event.target.value)}
            onKeyDown={onKeyDown}
        />
    );
}
