/*
Copyright 2026 CIRQLE.

SPDX-License-Identifier: AGPL-3.0-only
*/

// @vitest-environment happy-dom

import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen } from "test-utils-rtl";

import { CirqleInboxNotices } from "./CirqleInboxNotices";
import { type Inbox } from "./CirqleInboxes";
import { CirqleUiStore } from "./CirqleUiStore";

const inbox = (spaceId: string, label: string, connected: boolean, restrictedUntil?: number): Inbox => ({
    spaceId,
    network: "whatsapp",
    label,
    childIds: new Set(),
    connected,
    restrictedUntil,
    contactPhones: new Map(),
    ownUsers: new Set(),
});

const notices = (): string[] => screen.queryAllByRole("status").map((line) => line.textContent ?? "");

describe("CirqleInboxNotices", () => {
    beforeEach(() => {
        vi.useFakeTimers();
        CirqleUiStore.pickedNumbers = [];
    });
    afterEach(() => vi.useRealTimers());

    const soon = (): number => Date.now() + 60_000;

    it("shows under All numbers only the restrictions of connected numbers", () => {
        render(
            <CirqleInboxNotices
                inboxes={[
                    inbox("!a:s", "Main", true, soon()),
                    inbox("!b:s", "TX", false, soon()),
                    inbox("!c:s", "Sales", false),
                ]}
            />,
        );
        expect(notices()).toEqual([expect.stringMatching(/^Main — WhatsApp restricts new chats until /)]);
    });

    it("tells a picked number that is disconnected and restricted", () => {
        CirqleUiStore.pickedNumbers = ["!b:s"];
        render(
            <CirqleInboxNotices inboxes={[inbox("!a:s", "Main", true, soon()), inbox("!b:s", "TX", false, soon())]} />,
        );
        expect(notices()).toEqual([
            expect.stringMatching(/^TX — Disconnected\. .* WhatsApp restricts new chats until /),
        ]);
    });

    it("drops a restriction once it ends", () => {
        render(<CirqleInboxNotices inboxes={[inbox("!a:s", "Main", true, soon())]} />);
        expect(notices()).toHaveLength(1);
        act(() => vi.advanceTimersByTime(61_000));
        expect(notices()).toEqual([]);
    });
});
