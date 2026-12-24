# CIRQLE Messenger (Element Web fork)

Element Web v1.12.30 with a WhatsApp Web layout in CIRQLE style, for CIRQLE staff
in the browser. Branch `cirqle`. The owner-approved concept is the canvas
"CIRQLE Messenger — новый интерфейс" (artboards Main, Empty, NumberPicker,
NewChat, GroupInfo, Phone).

The server side does not change: the relay bot (tesla-prep/cirqle-agents,
`code/team-messenger-relay-bot`) answers Element's own people search and
createRoom, and this UI sends exactly those requests.

## What is ours

Everything lives in two places; upstream files only get one-line hooks marked
`CIRQLE`, so an upstream merge keeps them easily.

| Where | What |
|---|---|
| `apps/web/src/cirqle/` | rail (Channels only while a number has a channel), chat list and its order, number picker, New chat, New group, Contacts and the contact form, Group info, Contact info, member card, header, empty side, composer buttons, timeline sides, forced settings |
| `apps/web/res/themes/light/css/cirqle/` | the look, imported unlayered at the end of `light.pcss` so it wins over Element's layered CSS |
| `apps/web/res/fonts/Source_Serif_4/`, `apps/web/res/img/cirqle/` | heading font (OFL) and the shield logo |
| `cirqle/` | `config.json`, `manifest.json`, `deploy.sh`, `nginx.conf` |
| `apps/web/res/cirqle-icons/` | home screen icons (any and maskable), the iOS icon, favicon, notification badge, iOS launch screens |

Hooks in upstream files (each one line or a small block):

| File | Hook |
|---|---|
| `res/themes/light/css/light.pcss` | imports `cirqle/_cirqle.pcss` |
| `vector/index.ts` | phones open the app (phone layout), not Element's mobile guide |
| `settings/watchers/ThemeWatcher.ts` | always the light theme |
| `settings/SettingsStore.ts` | `CIRQLE_FORCED_SETTINGS` (bubbles, timestamps, previews, one list, all rooms under All numbers, newest first) |
| `stores/room-list-v3/skip-list/sorters/BaseRecencySorter.ts` | chats sorted by their last message (`cirqle/CirqleActivity.ts`) |
| `stores/room-list-v3/RoomListStoreV3.ts` | a chat moves when the server tells us its last message |
| `stores/room-list-v3/skip-list/sorters/RecencySorter.ts` | muted chats keep their place by recency |
| `stores/ToastStore.ts` | no key backup, verification or analytics toasts |
| `customisations/helpers/UIComponents.ts` | no room directory, integrations, space creation |
| `shouldHideEvent.ts` | room state events (joins, renames) hidden, tombstones kept; messages a staff member deleted "for me" hidden (`cirqle/CirqleMessages.ts`) |
| `structures/TimelinePanel.tsx` | the timeline redraws when a message is deleted "for me" |
| `hooks/usePermalink.ts` (QA 27.10) | a mention of someone not loaded yet shows their number (or "WhatsApp contact"), and names lose the bridge's "(WA)" (`cirqleMentionName`) |
| `hooks/usePermalink.ts` | a mention or "In reply to" pill names the person without their Matrix ID |
| `structures/LoggedInView.tsx` | rail in place of the space bar, list 360 px |
| `structures/LeftPanel.tsx` | chat list in place of the room list |
| `structures/HomePage.tsx` | empty side |
| `structures/RightPanel.tsx` | Contact info and Group info for bridged chats in place of the room summary and People; the member card in place of user info everywhere (`cirqle/CirqleRightPanel.tsx`) |
| `views/rooms/RoomHeader/RoomHeader.tsx` | name without "(WA)", subtitle, back arrow, search and menu |
| `views/rooms/EventTile.tsx` | staff messages and the number's own ghost (what the owner sends from the phone) on our side; customer name hidden in private chats; in groups the sender's avatar beside the first bubble of a run, which opens their card (`cirqle/CirqleSenderAvatar.tsx`) |
| `views/rooms/MessageComposerButtons.tsx`, `views/rooms/MessageComposer.tsx` | microphone beside the input, on phones too |
| `ContentMessages.ts`, `views/dialogs/UploadConfirmDialog.tsx`, `views/rooms/SendMessageComposer.tsx` | in a WhatsApp chat a file goes with a caption, one WhatsApp message: the window confirming the first file has "Add a caption" with what was typed in the input the file comes from (main timeline or thread), and Send sends the file with it; the field is Element's editor on a copy of the input's stored draft (the open input stores it on request through Element's dispatcher), so mentions stay pills; the caption is the event's body beside `filename` (MSC2530), built as the input builds a message; not for kinds of file WhatsApp drops a caption on (`file` in `com.beeper.room_features`: audio); the input is untouched until the file's event is made, then its text is cleared (Element's queue holds the caption, sent or not sent) unless it changed meanwhile, and a reply chosen since stays; if the file fails before that (upload failed, refused or cancelled), the caption as the window left it goes back to an unchanged or empty input; Telegram and plain Matrix rooms keep Element's window (`cirqle/CirqleCaption.tsx`, `cirqle/_upload.pcss`, e2e `playwright/e2e/cirqle/caption.spec.ts`) |
| `views/rooms/VoiceRecordComposerTile.tsx` | recording a voice message takes the whole row, WhatsApp Web style: delete, red dot and time, waveform, pause; paused, it plays back and continues (`cirqle/CirqleVoiceRecorder.tsx`); the audio context is made in the tap on the microphone, a microphone that cannot be used is named by its cause (off, busy, none), and a recording that heard only silence is not sent (`cirqle/CirqleMic.ts`) |
| `audio/VoiceRecording.ts`, `audio/VoiceMessageRecording.ts` | pause and resume: the encoder flushes and the audio context is suspended, so the clock and the length stand still; the recorder records into the context made in the tap (iOS) and lets the microphone go when it fails to start; the recording's levels for the silence check (`cirqle/CirqleMic.ts`) |
| `audio/Playback.ts`, `audio/PlaybackClock.ts` | voice messages play through an audio element of their own, so 1.5× and 2× keep the pitch; the clock reads the element (`cirqle/CirqleVoiceSpeed.ts`) |
| `views/audio_messages/RecordingPlayback.tsx` | the speed button while a voice message plays (`cirqle/CirqleVoiceSpeedButton.tsx`); press or drag along the waveform to seek, no seek dot (`cirqle/CirqleWaveform.ts`) |
| `views/audio_messages/Waveform.tsx` | bars fill as the message plays, the playing one part way (`--fill`, `cirqle/CirqleWaveform.ts`) |
| `views/audio_messages/AudioPlayerBase.tsx` | arrow keys skip 5 s without the focused seek bar undoing it |
| `vector/init.tsx`, `i18n/settings.ts` | English for everyone |
| `settings/SettingsStore.ts` (second line) | read receipts and typing always sent: the relay bot passes them on from the number |
| `slash-commands/command.ts` | slash commands: only /plain, /shrug, /tableflip, /unflip, /lenny |
| `autocomplete/NotifProvider.tsx` | no @room |
| `utils/DialogOpener.ts` | room settings open the chat's info panel (header avatar included) |
| `structures/MatrixChat.tsx` | Ctrl/Cmd+K focuses the chat list search, no Spotlight |
| `stores/right-panel/RightPanelStore.ts` | on a phone a chat opens on its messages, not on the info panel left open in it (`cirqleChatOpensOnMessages`) |
| `cirqle/CirqleChatList.tsx` → `cirqle/CirqleWarmup.ts` | the top 30 chats of the list are paged back ahead of time, one page of 150 events each (and the chat under the finger, or under the mouse on a computer, first), so a chat opens without the 2-4 s spinner |
| `MatrixClientPeg.ts` | no device dehydration at start: staff have no secret storage, and it cost two round trips before the first sync |
| `MatrixClientPeg.ts` (second line) | history pages (`/messages`, `/context`) come without room member events (`skipCirqleMembersInHistory` in `cirqle/CirqleWarmup.ts`): in a bridged group they were most of every page and are hidden anyway |
| `Lifecycle.ts` (`handleLoadSessionFailure`) | when the crypto WASM or a script did not download (a dropped connection, a network change), the page reloads for another try, twice at most in two minutes, instead of "Unable to load session", whose way out signs the person out (`reloadCirqleAfterDownloadFailure` in `cirqle/CirqleFeatures.ts`) |
| `Lifecycle.ts` (second line) | a session signed in when the API was at matrix.cirqlecirqle.com moves to chat.cirqlecirqle.com without a new sign-in (`cirqleMovedHomeserverUrl`, «One domain») |
| `vector/getconfig.ts` | config.json is asked for without a cache buster, so the copy `index.html` preloads is used |
| `patches/matrix-js-sdk@43.0.0.patch` | the chat list shows from the browser's copy without waiting for the network: a bridge's delivery status (`com.beeper.message_send_status`) whose message is not loaded no longer holds up the start to fetch that message («One domain») |
| `patches/matrix-js-sdk@43.0.0.patch` (second change) | a history page that comes back after a limited sync dropped its timeline is thrown away (`EventTimelineSet.addEventsToTimeline`): added, it joined the old copy of the chat to the new one, so messages showed two or three times and deleted ones came back with their text; the warmup pages the current live timeline each time (VLA-389, `cirqle/CirqleTimelineReset.test.ts`) |
| `views/dialogs/UserSettingsDialog.tsx` | settings tabs staff need, a short Preferences (`cirqle/CirqleSettings.tsx`) |
| `settings/tabs/user/HelpUserSettingsTab.tsx` | no access token |
| `views/messages/MPollBody.tsx` | polls show votes, voting is on the phone |
| `context_menus/MessageContextMenu.tsx` | no thread, Share, Copy link, Report, View source; "Delete for everyone" for our own messages, "Delete" for anyone else's with WhatsApp's "Delete for everyone" (in a group where our number is an admin and staff may redact) or "Delete for me" (`cirqle/CirqleMessages.ts`, `cirqle/CirqleDeleteDialog.tsx`); a row of reactions on top and Copy for the whole text (`cirqle/CirqleMessageMenu.tsx`); the emoji picker it opens is a sheet on phones |
| `SupportedBrowser.ts` | phones are a supported browser (`cirqle/CirqleMobile.ts`) |
| `viewmodels/structures/ResizerViewModel.ts` | the chat list never collapses: no auto-collapse under 768 px, the saved `RoomList.isPanelCollapsed` ignored |
| `viewmodels/room/timeline/event-tile/DisambiguatedProfileViewModel.ts` | a sender's name without the Matrix ID, even when two have the same name; in a group, a customer's number after the name, quieter, on one line (`cirqle/CirqleSenderPhone.ts`: from the ghost, or from `contact_phones` for a LID; not for staff, our own ghosts or Telegram) |
| `views/rooms/JumpToBottomButton.tsx`, `structures/RoomView.tsx` | on a touch screen the jump-to-latest button leaves the keyboard as it was (it does not take the focus from the composer, nor focus it), and a reaction or a closed dialog does not bring the keyboard up (`cirqle/CirqleMobile.ts`) |
| `structures/RoomView.tsx` (second hook) | the jump-to-latest button shows only once the timeline is scrolled up past its height, not a few pixels off the end, where it covered the time of the last message (`isCirqleNearTimelineEnd`) |
| `structures/MatrixChat.tsx`, `views/rooms/BasicMessageComposer.tsx` | on a touch screen an opened chat does not focus the message field, so the keyboard comes up only on a tap in it; an edit's field still does (`cirqle/CirqleMobile.ts`) |
| `structures/ScrollPanel.tsx` | on a touch screen the timeline keeps its bottom while the chat changes height with the keyboard (`cirqle/CirqleMobile.ts`) |
| `viewmodels/room/timeline/event-tile/timestamp/MessageTimestampViewModel.ts` | no full-date tooltip on a touch screen, where a tap on a message opened it |
| `views/messages/MBodyFactory.tsx` | Telegram's round video message is a small circle (`cirqle/CirqleTimeline.ts`) |
| `vector/init.tsx` (second line) | on touch screens the app follows the keyboard and a long press opens a message's menu (`cirqle/CirqleMobile.ts`) |
| `vector/index.html` | `interactive-widget=resizes-content` and `viewport-fit=cover` in the viewport; CIRQLE's title, icons, iOS home screen tags and launch screens; the light theme, config.json and the crypto WASM (at low priority) are preloaded with the page instead of after the scripts |
| `vector/init.tsx` (`loadTheme`) | a theme stylesheet still loading after Element's 2 s of polling no longer stops the app with "Your Element is misconfigured" (`cirqleThemeStillLoading` in `cirqle/CirqleFeatures.ts`) |
| `webpack.config.ts` | copies `cirqle/manifest.json` as `manifest.json` and `res/cirqle-icons/` |
| `viewmodels/room/EventTileActionBarViewModel.ts` | hover bar without Reply in thread and Pin |
| `views/dialogs/ConfirmRedactDialog.tsx` | "Delete for everyone?" without a reason |
| `views/dialogs/InviteDialog.tsx` | Add member offers the contacts of the group's own number only (`cirqle/CirqleInviteRefusals.ts`); worded "Add to <group>", names contacts by name or number, and asks "Add +7 918 188 8877 to <group>?" in place of Element's "Invite new contacts to this room?" identity warning (`cirqle/CirqleAddMember.ts`) |
| `views/dialogs/invite/DMRoomTile.tsx` | a suggestion shows the contact's name and number, not the relay bot's Matrix ID |
| `utils/EventUtils.ts` | Edit only while the network takes it (`com.beeper.room_features`, `cirqle/CirqleMessages.ts`) |
| `views/dialogs/ForwardDialog.tsx` | Forward only to chats of the same number, after "Forward to …?" (`cirqle/CirqleForward.ts`) |
| `views/rooms/EventTile/ReactionsRowAdapter.tsx` | our number's reaction counted once, its latest shown (`cirqle/CirqleReactions.ts`) |
| `emojipicker/ReactionPicker.tsx`, `reactions/ReactionsRowButtonViewModel.ts` | a new reaction takes our previous one back, as WhatsApp replaces it |
| `autocomplete/UserProvider.tsx` | @ offers the customers, not colleagues, service users or our own number |
| `serviceworker/index.ts` | Web Push: shows customers' messages, opens the chat on a click (`cirqle/CirqleServiceWorker.ts`) |
| `Notifier.ts` | no Element notification or sound while this device gets Web Push: the service worker shows it |
| `Lifecycle.ts` | sign out drops this device's push subscription (`cirqle/CirqlePush.ts`) |
| `views/rooms/EventTile.tsx` | under a message the network refused: "Not delivered to WhatsApp: …" (`com.beeper.message_send_status`, `cirqle/CirqleDelivery.tsx`); also when our reaction did not get through ("Reaction 🤟 not delivered: Telegram takes only its standard reactions") |
| `emojipicker/ReactionPicker.tsx`, `views/rooms/EventTile/ReactionsRowAdapter.tsx` | reactions limited to what the network takes (`allowed_reactions` in `com.beeper.room_features`): Telegram's standard set; a customer's other emoji can't be added to |
| `packages/shared-components/.../EmojiPicker.tsx`, `QuickReactions.tsx`, `emojipicker/EmojiPickerWithRecents.tsx` | `emojiFilter` prop: only the emoji it lets through are offered (generic, used by the line above) |

Hooks that take stock Element's own screens away (from `vector/init.tsx` down) are behind
`isCirqleMessenger()` (`brand` in `cirqle/config.json`), so Element's own unit tests
still test stock Element.

## How chats map to numbers

Each connected WhatsApp number or Telegram account has the bridge's personal
filtering space, renamed by the relay bot "WhatsApp · Main #1"; its topic ends
with the number and the account user `@account_<bridge>_<name>` is a member.
The number picker picks one number, or several with the round ticks ("3 numbers";
kept in this browser as `cirqle_picked_numbers`); one picked number is also
Element's active space, several or none is Home ("All numbers"). The list reads
the chats each picked space lists itself, plus the groups of a WhatsApp community
listed in it, plus every bridged group the number's account user is in (a number
in a community's announcements, "CIRQLE | Frisco", but not in the community
itself never gets that group in its space); not Element's space, which also
pulls in private chats with anyone in the space. A chat's number line names the
numbers it belongs to. WhatsApp's Status (`status@broadcast`) is never a chat.

The relay bot also keeps, in each number's space:

- `com.cirqle.team_messenger.number_users`: the number's own bridge users, for
  our side of the timeline;
- `com.cirqle.team_messenger.inbox` `{ "connected": false, "number", "state" }` once the
  network ended the number's session: the picker marks it Disconnected, All numbers and
  Write from leave it out, its chats stay readable when it is picked.
  The chat list uses optional `error` and `hold_reason` to explain a lost session.
  A connected inbox can also have `restricted_until` and `enforcement_type`.
  Its warning expires locally without requiring a new state event;
- `com.cirqle.team_messenger.contact_phones` `{ "phones": { "<chat's bridge id>":
  "+7…" } }`: customers' numbers WhatsApp hides behind LIDs, shown beside a
  private chat's name when another chat in the list has the same name.

## Phones

The same app on a phone, laid out like WhatsApp there (`_narrow.pcss`, `cirqle/CirqleMobile.ts`):

- under 768 px, and on a phone turned sideways (a coarse pointer, under 500 px tall), the
  list fills the screen and an open chat covers it, with a back arrow; a tablet keeps the
  computer layout, and the list never collapses there;
- the ⋮ menu of the list holds what the rail holds on a computer: New group, Channels,
  Contacts, Settings, Profile, Sign out;
- every field has 16 px text on a touch screen (iOS zooms into smaller ones), and the app
  is as tall as the visual viewport, so the keyboard raises the composer instead of
  scrolling the page away;
- a long press on a message opens its menu (reactions, Copy, Reply, Forward, Delete) as a
  sheet at the bottom; the desktop hover bar does not show on a tap;
- the keyboard comes up only on a tap in the message field: not on opening a chat, after a
  reaction, or on the jump-to-latest button, and the timeline keeps its bottom above the
  composer while the keyboard comes and goes;
- a wide message (a video) never makes the chat wider than the screen; our last message's
  "sent" mark stays inside the row;
- no "does not support this browser" on phones.

## On the home screen

CIRQLE Messenger installs as an app: Android Chrome offers "Install app", iPhone
Safari has Share → Add to Home Screen. It opens full screen as "CIRQLE" with the
shield icon (`cirqle/manifest.json`: `start_url` `/`, `display` standalone, white
`theme_color` like the header, green `background_color` for Android's launch
screen; `index.html`: `apple-touch-icon`, `apple-mobile-web-app-*` and an
`apple-touch-startup-image` per iPhone size). With `viewport-fit=cover` the app
pads itself by `env(safe-area-inset-*)` (notch, home indicator, a phone turned
sideways) and drops the bottom one while the keyboard is up (`cirqle_keyboard`,
`CirqleMobile.ts`). Every screen staff reach on a phone has its own back arrow or
close button, so nothing needs the browser's. An installed iPhone app keeps its own
storage, separate from Safari: staff sign in once more inside it.

The icons are drawn from `res/img/cirqle/cirqle-shield-outlined-marble.svg` on
CIRQLE green; to redraw them, render that SVG at the sizes in `res/cirqle-icons/`.

## New chat and Contacts

CIRQLE has one contact book, the same on every number (VLA-864). The relay bot
keeps it (tesla-prep/cirqle-agents, one state event per contact keyed by the
number in E.164) and answers, all `POST` under `/_matrix/client/unstable`:

- `/com.cirqle/contacts` `{}`: the book and `can_edit`, true for staff with Write on
  "Messenger contacts" in Directory;
- `/com.cirqle/contacts/save` `{number, name, previous_number?}`: add, or change the
  contact that has `previous_number` (its name, its number or both);
- `/com.cirqle/contacts/delete` `{number}`;
- `/com.cirqle/phone_book` `{network, account}`: the same book as the number's
  `@newchat_<bridge>_<inbox>_=<digits>` users, which start a chat as the search does.

Contacts (the rail, or ⋮ on a phone; `cirqle/CirqleContacts.tsx`, the form `cirqle/CirqleContactForm.tsx`, `cirqle/CirqleSharedContacts.ts`)
lists the book by name, searched by name or digits. Staff who may change it get
New contact on top and Edit contact (with Delete contact… after a confirmation)
on a click; for everyone else a click opens New chat with the number, where they
pick the number to write from. The bot's refusals ("… is already in contacts as «…»")
are shown under the form as they are.

New chat (`cirqle/CirqleNewChat.tsx`) lists Contacts, the book on the picked number,
and under it "Chats on <number>", the number's private chats with anyone the book
does not have (by the number). The book answers a name; the bridge is asked
(`user_directory/search`) only for a typed number or Telegram username. New contact
sits under New group for staff who may change the book. The number's own phone book
(what WhatsApp copied from its phone) is no longer offered. Contacts and New chat
read the book when they open, every 30 s while open and when the window comes back
to the front (`useLiveBook` in `cirqle/CirqlePhoneBook.ts`), so a change anyone makes
shows on every open screen within a minute. The panel's parts are in
`cirqle/CirqleNewChatSections.tsx`.

The e2e `playwright/e2e/cirqle/contacts.spec.ts` goes rail → Contacts → New contact →
Save → New chat on a real Synapse (testcontainers), with the relay bot's API answered
by `page.route`. With colima on a Mac: `colima start`, then run it with
`DOCKER_HOST=unix://$HOME/.colima/default/docker.sock TESTCONTAINERS_DOCKER_SOCKET_OVERRIDE=/var/run/docker.sock`
(`cd apps/web && pnpm test:playwright -- playwright/e2e/cirqle/contacts.spec.ts --project=Chrome --ignore-snapshots`).

## Leave group

Leave group… in Group info (WhatsApp groups only) takes the number itself out of
the group, for everyone at CIRQLE, after a confirmation: the relay bot's
`POST /_matrix/client/unstable/com.cirqle/leave_group` (`cirqle/CirqleLeaveGroup.ts`).
It needs that endpoint deployed (cirqle-agents#174) before this client.

## Invite links

Group info of a WhatsApp group has Invite to group via link, and a community's group
(one that names a WhatsApp community space as its `m.space.parent`) also Invite to
community via link (`cirqle/CirqleInviteLink.tsx`, VLA-1722). The dialog shows the
link, Copy link, Share link (where the browser can share), its QR code and, where
one of our connected numbers is an admin, Reset link after a confirmation. The link
comes from the relay bot's `POST /_matrix/client/unstable/com.cirqle/invite_link`
`{room_id, reset}` → `{link}`, which asks WhatsApp through one of our numbers in
the group; its refusals are shown as they are. It needs that endpoint deployed
before this client.

## Group admins and members

Group info marks WhatsApp's admins "Group admin" (power level 50, the creator 75).
Where our number is an admin, each member has a menu, as on WhatsApp: Make group
admin or Dismiss as admin (WhatsApp groups; not for the creator or our own
numbers) and Remove. Make and Dismiss go through the relay bot's
`POST /_matrix/client/unstable/com.cirqle/group_admin` `{room_id, user_id, admin}`
(`cirqle/CirqleGroupAdmin.ts`), which has our bridge build promote or demote the
person on WhatsApp (cirqle-agents#180, tesla-prep/mautrix-whatsapp#5); before
that is deployed the client says the server needs an update. Matrix power levels
can't do it: an admin's 50 may not lower another admin's 50. A member opens their
card. Our number's own ghost (what its phone sends as) is not listed twice.

## Deleting someone else's message

"Delete" on a customer's or colleague's message asks, as WhatsApp does: Delete for
everyone, only in a group where our number is an admin, within the network's time
limit, and only when the staff member's power level lets them redact (the relay
bot raises staff there; the bridge then deletes it as the admin), or Delete for me,
which hides it from this staff member alone, in every window: room account data
`com.cirqle.hidden_events` `{event_ids}`, the latest 500 per chat. Our own messages
keep "Delete for everyone".

## Channels

The rail shows Channels while a picked number has one. New channel (⋮, or ✎ inside
Channels) asks for the WhatsApp number and the name, and creates a public room in
that number's space, which the relay bot answers with the real channel; WhatsApp's
refusal on numbers that can't have channels is shown as the bot words it.

## What the networks refuse

The bridges publish in every chat what the network takes (`com.beeper.room_features`:
WhatsApp edits for 15 minutes, deletes for everyone for 2 days) and answer every
message, edit and delete (`com.beeper.message_send_status`). Edit and "Delete for
everyone" are offered only within those limits, and a refusal is written under the
message. A refused Add member comes back as the reason of the relay bot's
`@newchat_` user leaving (`cirqle/CirqleInviteRefusals.ts`), shown to whoever invited.

## Chat order

Newest message on top, as on WhatsApp: a message anyone in the chat wrote, in or
out, text, media, voice, files, stickers or polls. Room state (joins, renames,
avatars), the bridge bots' and relay bot's messages, edits, reactions and
receipts do not move a chat. Element only looks at the last 20 events sync
loaded; when none of them is a message, `CirqleActivity` asks the server
(`/messages` filtered to message types) for the last one before them, four
rooms at a time, and keeps the answer in `localStorage` (`cirqle_chat_activity`)
until that room's loaded events change. Muted chats keep their place, as on
WhatsApp; low priority chats still go to the bottom, as in stock Element.

The line under a chat's name is that same message (`CirqlePreview`): "You: " for
our own, a colleague's first name for theirs, the sender's short name in groups,
nothing in a private chat, and an icon and a word for photos, voice and files.

## Notifications (Web Push)

Customers' new messages reach a device even with CIRQLE Messenger closed, on
phones from the Home Screen (iPhone: Share → Add to Home Screen first). Settings →
Notifications has "Notifications on this device" (`cirqle/CirqleNotificationsTab.tsx`);
a toast offers it once ("Get new messages on this phone", in place of Element's
"Enable desktop notifications"). The browser asks for the permission only on that
click.

```text
CIRQLE Messenger ── PushManager.subscribe(VAPID key) ──> browser's push service (FCM, Apple, Mozilla, Windows)
   └─ POST /pushers/set (pushkey = p256dh; endpoint, auth, events_only) ──> tuwunel
tuwunel ── customer's message ──> matrix.cirqlecirqle.com/_matrix/push/v1/notify ── nginx ──> Sygnal ──> push service ──> sw.js
```

- `cirqle_push` in `cirqle/config.json`: gateway, app id, `show_message_text` (false: "New
  message" only) and the VAPID public key, which `cirqle/deploy.sh` reads from the server
  (`data/sygnal/vapid_public_key.txt`, made by cirqle-agents `deploy/team-messenger/sygnal-keys.sh`).
  Without the key every part of it hides and Element's own Notifications tab stays.
- Who notifies is the account's push rules (`cirqle/CirqlePushRules.ts`), which the client
  keeps: `com.cirqle.customer.*` (underride) notify for bridge ghosts' messages, stickers
  and polls, `com.cirqle.ours` after them keeps everyone else quiet (staff, service users,
  bots), and `com.cirqle.own.<ghost>` (override) the numbers' own ghosts. Element's mutes,
  notices, edits and reactions rules still come first. The homeserver counts unread
  messages with the same rules, so a chat a colleague or the number answered is not unread.
- The service worker has no client state: the app keeps a chat map (number, group) in
  IndexedDB `cirqle-push`. One notification per chat (tag = room id) with its last four
  messages and "via Main #1 · WhatsApp"; none while that chat is open in the window in
  front. A chat's notifications close once it is read anywhere, on every device where
  the app is running (a closed app cannot hear of it).

## One domain

Since 27.10.2026 the app talks to the homeserver at `https://chat.cirqlecirqle.com/_matrix`
(`base_url` in `cirqle/config.json`), on its own domain. The server is in Ashburn,
about 270-290 ms from Vietnam, so the start is mostly waiting for answers in turn.
With the API on matrix.cirqlecirqle.com every request carried an Authorization
header to another site and waited for a CORS preflight first (its cache is per URL,
and `/sync?since=…`, `/messages?from=…`, `/event/…` are new every time), and the
first request paid for a second connection. Now the page and the API share one
HTTP/2 connection and none of it is preflighted.

- nginx (tesla-prep/cirqle-agents `deploy/team-messenger/prod/nginx/team-messenger.conf`,
  excerpt in `cirqle/nginx.conf`) sends `/_matrix/` on chat. to tuwunel with
  `Host: matrix.cirqlecirqle.com`, so tuwunel sees no difference.
  matrix.cirqlecirqle.com stays for the bridges, Element X, FluffyChat and push.
- Sessions signed in before keep `mx_hs_url` = matrix.cirqlecirqle.com; at the next
  start `cirqleMovedHomeserverUrl` moves them to `base_url` because
  `cirqle_moved_homeservers` lists the old address. Same server, same token and
  device, no new sign-in. Sign-in itself (auth_metadata, Keycloak) stays on matrix.:
  tuwunel's sign-in cookie belongs to the host it starts on.
- Rollback: `base_url` back to matrix. and `"cirqle_moved_homeservers": ["https://chat.cirqlecirqle.com"]`,
  deploy, and only then the old nginx file (sessions moved to chat. need it until
  they start once more).
- `patches/matrix-js-sdk@43.0.0.patch`: at start the SDK replays the saved sync
  from the browser and then the list appears without the network, but for every
  relation whose parent is not loaded it fetched the parent first, one by one
  (`Room.addLiveEvents`). In our sync those are the bridges' delivery statuses, so
  the start waited for 4 rounds of `/event` (1.8 s on a computer). A delivery status
  is no longer worth that fetch: it goes straight to the room's relations, where it
  ended up after the fetch as well, and the ticks and «Not delivered» read it there
  as before. Other relations still fetch their parent.

## Build and deploy

```sh
pnpm install --frozen-lockfile
./cirqle/deploy.sh          # build, copy to /opt/team-messenger/prod/element-next/webapp
```

Served at https://chat.cirqlecirqle.com/ by the host nginx (`cirqle/nginx.conf`,
in `/etc/nginx/conf.d/team-messenger.conf`) since 2026-10-24. Until then it lived at
`/next/` beside the stock Element; `/next` and anything under it now answer 301 to
the same path at `/`, so old links and `/next/#/room/…` keep working, and
`/next/sw.js` hands browsers a service worker that unregisters the old `/next/` one.
The stock Element container (127.0.0.1:8085) is no longer proxied: it stays only
as a rollback.

Rollback to the stock Element at `/` (about a minute): put back
`/opt/team-messenger/backups/2026-10-24-root-switch/team-messenger.conf`, run
`nginx -t` and `systemctl reload nginx`.

## Updating from upstream

```sh
git fetch upstream --tags
git merge v1.12.NN          # keep the CIRQLE hooks on conflict
pnpm install && ./cirqle/deploy.sh
```

Stay on the version the stock Element container runs (1.12.30) while it is the
rollback: both use the browser's database, and a newer Element migrates it one way.
