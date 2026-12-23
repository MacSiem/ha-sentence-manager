# Changelog

## 5.4.3 (2026-12-23)

- Export and import in the card now keep everything: every phrase of an entry, its language, intent, slots and response, also with quotes, colons, `#`, emoji and line breaks. Before, only the first phrase was exported, and import saved every entry in Home Assistant's language. Exports made with older versions can still be imported.
- Import only adds entries. An entry that is already saved is skipped, and a saved entry that has the same phrase but other details stays as it is. The result says how many entries were added, how many were skipped and why, and, after an error, which ones were saved. For an entry that is not valid or too long, the result also gives the limits.
- **Import to editor** on the HA Sentences tab no longer adds second copies. An entry with several phrases stays one entry, in its own language. A pasted Home Assistant file now also keeps its slots and responses, and an intent in it that cannot be read is counted as an error. Only one import runs at a time; the other import button is greyed until it ends, also when the connection drops or the language changes in between. An import that is interrupted, also by leaving the dashboard and coming back to it, says how many entries were saved, and the import buttons work again. Another account sees nothing about it.
- Numbers, lists and other values that are not text in the slots of a hand-edited file keep their type when you edit, export or import the entry. The actions accept them too and save exactly what you give. One exception: a browser does not tell `1.0` from `1`, so after an export and import `1.0` is saved as `1`; editing the entry in the card keeps `1.0`.
- Editing an entry in the card sends only the fields you change. Line breaks in the other fields stay, an empty slot stays empty instead of becoming `string`, and a change made elsewhere to another field meanwhile is kept. When the same field was changed in both places, nothing is overwritten and the card says so. Changing the intent of a saved entry, which was ignored without a word, now shows a message.
- An unsaved draft in the Editor, a new sentence or changes to an open entry, stays when the connection drops, the list refreshes or you switch tabs and come back. It ends when you save it, press **Clear** or **+ New**, or open another entry. The card keeps it in memory only, so it is gone after you leave the dashboard, reload the page or change the account.
- When the reply to **Save** or **Undo** is lost, trying again first checks whether the entry was saved, so there is no second copy. Undo stays available while its request is running.
- When the integration failed to start, or was disabled or removed while Home Assistant is running, its actions stay available, so automations that use them are not reported as using unknown actions. Running one then shows a message that says what to do, in English or Polish. After you restart Home Assistant with the integration disabled or removed, Home Assistant does not load it, so the actions are missing until you enable or add it again.
- When the integration is not loaded, saving, editing or deleting from a card that is still open now says so, in English or Polish, instead of a bare `'storage'` error.
- A start that fails halfway now cleans up after itself, so you can reload the integration without restarting Home Assistant.
- **Developer tools → Actions → Create sentence** shows the description of the Sentences field instead of a translation error.
- A broken sentence file is reported in the log once, and again only after the file changes, instead of every time it is read. The message gives the file, the kind of error and the line and column, not the content of the file. Other errors are logged without the text of your sentences.
- A sentence file that cannot be read (broken YAML, an impossible date such as `2026-13-45`, a wrong layout, very deep nesting, no permission) no longer keeps the whole list from loading. The other files stay on the list. Adding, changing or deleting an entry in the broken file is refused, the card and the actions name the file and say what to check, and the file and the IDs of its entries stay as they are.
- An empty sentence file, or one with an empty `intents:` or `data:`, takes new entries instead of failing.
- When saving, deleting, importing or loading the list fails, the card gives the reason in English or Polish instead of the server's English text or an error number. After a lost connection it says that the change may have been saved, and trying again also reloads Assist when the change is already there. When a saved entry changed meanwhile, the card refreshes the list itself and says that you can just try again.
- When **Reload sentences** on a small card fails, one message says why.
- Messages of the card stay long enough to read. An error stays for at least 12 seconds, longer when the text is long, and has a close button that also works from the keyboard. Switching tabs or a refresh does not remove it. A confirmation stays for at least 4 seconds and does not block the buttons under it. A new message replaces the previous one, screen readers announce them, and the text is easy to read in the light and dark theme.
- **Undo** after a deletion brings back the whole entry, also the fields you added to it in the file by hand, such as `requires_context`. If the integration was reloaded in the meantime, only the phrases, slots and response come back and the card says so.
- Deleting the last entry of a file no longer deletes lists, expansion rules and other content you wrote in that file by hand. The file is removed only when nothing else is in it. As with every change made by the card, comments in the file are not kept.
- When an import was interrupted after everything was saved and the account is no longer an administrator, the card says to ask an administrator to reload the sentences.
- In **Developer tools → Actions → Create sentence** the description of the Slots field says that a value can be text, a number or a list.
- On the small card sizes, a validation error now also tints the card background red, and the error text is easier to read in the light and dark theme. Compact cards keep the same height for administrators and household members, and show the full text of a cut-off line when you point at it. On a narrow compact card, such as half the width of a phone, the number of sentences, **No data** or **Not set up** is shown whole instead of a cut-off name next to it. A name you set yourself stays, shortened when there is no room for it, and goes only on a very narrow card.

## 5.4.2 (2026-12-20)

- Add two repairs that appear only when you have to act. **Assist cannot load some saved sentences** counts the problems by kind (unreadable files, wrong layout, empty sentences, template mistakes) and says how to fix them. **Sentence Manager cannot read the custom_sentences folder** appears when the folder is a symlink or cannot be read. Both are in English and Polish, carry counts only and disappear by themselves after the next successful check. The validation repair is shown to administrators also while household reading is restricted.
- Service errors that the user can act on now say what to do next (a missing entry ID, an empty sentence, an invalid entry).
- One tap sends one request: Save, Delete, Import and Undo ignore a second tap while the first request runs, and Save shows that it is busy.
- After a deletion the card offers **Undo** for 30 seconds. It saves the entry again with the same language, intent, sentences, slots and response; the entry gets a new ID. The offer ends on an account or role change.
- Household members see Edit and Delete on the Sentences list and Import in Import/Export greyed, with the reason above them, instead of the controls being left out. The Editor tab stays hidden for them, as in 5.4.1.
- The Test tab still only checks the match and executes nothing.
- Services refuse an inactive account as well as a non-administrator. Called from an automation or script, `list_sentences` returns only `id`, `language`, `intent` and `revision`; people who are administrators still get the phrases, slots and responses.
- Saving a sentence entry, from the card or with the create and update services, now has upper limits: 1000 sentences, 2000 characters per sentence, 100 slots (names up to 255 and values up to 2000 characters) and a 10000-character response. Normal entries are far below these limits. An entry above them is not saved and the error says which limit it went over.

**Fixed**

- The Test result and the list of Home Assistant sentences say **No data** (Polish: **Brak danych**) where they showed a raw "Unknown" / "Nieznane".
- Times on a 12-hour clock show the hour like Home Assistant ("9:00 PM", not "09:00 PM"); 24-hour times stay "09:00".
- When the integration is not loaded, the card says that HA Sentence Manager is not set up and where to add it (**Settings → Devices & services → Add integration → HA Sentence Manager**) instead of "Could not load sentences: Unknown command."
- Greyed secondary, small and **Delete** buttons (for example **Retry failed** during an import) look unavailable.
- A name that is cut off on a Button or Tile shows in full when you point at it. (The same change goes to the shared card layout module, ha-tools-shared 1.0.4.)

## 5.4.1 (2026-12-07)

- The window opened from the `button`, `tile` and `compact` sizes shows the title once, in its own header. Keyboard focus stays inside the window, the dashboard behind it cannot be used while it is open, and focus returns to the card when it closes. Button and tile sizes follow the proportions of Bubble Card buttons.
- On a phone, or with the sidebar hidden, the **Sentence Manager** sidebar panel shows the Home Assistant toolbar with the menu button and the title, so the sidebar can be opened from the panel. The card's own title is not repeated under it.
- On a phone or in a narrow dashboard column the tabs wrap into even rows (six as 3 + 3) instead of the last tab being cut off at the edge; from about 700 px wide they stay on one line. The collapsed **How do voice commands work?** help is a single row without the empty space below it. The content of every tab now starts right below the tabs and uses the card's padding, without the empty space above it and the extra indent at the sides on a phone.
- Household members no longer see the **Editor** tab, which only said that editing needs an administrator. A card that opens on the Editor tab opens the next tab for them, and the Editor tab comes back when the user becomes an administrator.
- The shared card layout module is updated to 1.0.3. Without `variant` the card looks and behaves exactly as before.

## 5.4.0 (2026-12-07)

- Add three small card sizes for dashboards: `variant: button`, `tile` and `compact`. They show the number of saved sentences and, separately, any validation errors, and fit next to bubble or Mushroom buttons. A tap opens the full Sentence Manager in a dialog. Without `variant` the card looks and behaves exactly as before.
- Household members see the small sizes from the integration's sensors, without any administrator request. The colour is red only when Assist cannot load a saved sentence or file; without validation data it stays neutral.
- Administrators get a **Reload sentences** button on the small sizes. It asks for confirmation before reloading Assist sentences and reports whether the reload worked.
- The visual card editor now covers every option: card size, style, icon, name, tap, hold and double tap actions, visible tabs, first tab, the Assist language, the help panel and the support link. Clearing the size returns the card to the full layout without losing the other settings.
- Add a **Sentence validation problem** binary sensor and a diagnostic **Sentence validation errors** sensor. They check the saved sentence files the way Assist loads them and report counts only, never phrases or file names. Use them to get notified when a hand-edited file stops Assist from understanding a language.
- The entry and error counters keep long-term statistics, and every entity has its own icon.
- Download diagnostics for the integration: version, options and counts, without sentences, intents or file paths.
- The browser picks up a new card version right after an update: the card URL now changes with the file content and the file is cached by the browser.
- The card is listed as **HA Sentence Manager** in the dashboard card picker, with a link to the documentation, and loading the script twice no longer adds a second entry.

## 5.3.1 (2026-12-06)

- The Test tab no longer runs the command it tests. It now only asks Home Assistant what the sentence matches and shows the intent, slots, target entities, the matched sentence template and whether it came from a built-in sentence, a custom sentence (with its file) or an automation sentence trigger. Lights, locks, covers and automations are left untouched, and the result states that nothing was executed.
- Show "No match" when no sentence or intent matches, and the closest intent with its unmatched slots as Partial.
- Refuse the test with a clear message if Home Assistant cannot check a match without running the command, instead of executing it.
- Check again after an unreadable reply without a warning, because nothing is executed.
- The results report records the match source of the latest test instead of the Assist response type.

## 5.3.0 (2026-12-05)

- Configure the visible tabs, the default tab and the help panel in the visual card editor.
- Let administrators restrict who can view and export managed sentences. Existing dashboards retain household read access by default.
- Add a sensor for managed entries, a sensor with the time of the last change and an administrator-only reload button, grouped under one HA Sentence Manager device.
- Create, update, delete and list saved sentences from automations and scripts with new administrator-only services.
- Fire the `ha_sentence_manager_changed` event after every saved change, for use as an automation trigger.
- Show service names, fields and errors in English and Polish.
- Refresh the open card when saved sentences or household access change, while preserving drafts and keyboard focus.
- Keep the loaded HA sentences and collapsed intent sections in place while the list refreshes.
- Follow theme changes without re-reading styles on every Home Assistant update.
- Wrap long text between words in narrow cards and keep count badges on one line.
- Reject empty sentences and sentence templates with unclosed brackets instead of saving them, so one bad phrase no longer stops Assist from understanding every sentence in that language. The editor shows the reason in English or Polish.
- Keep HA sentences readable in narrow cards: phrases wrap between words and the summary labels no longer split mid-word.
- Use correct singular and Polish plural forms for sentence, intent, list and value counts, and show the languages actually listed on the HA Sentences tab.
- Support older Safari and iOS companion app versions that lack a recent JavaScript helper.

## 5.1.1 (2026-11-27)

- Reject a symlinked custom sentences root before accessing managed files.
- Preserve newer editor drafts when an earlier save completes, and show sentence reload outcomes separately from saved or deleted entries.
- Require an explicit successful reload acknowledgement; report partial or unconfirmed imports without claiming automatic Assist recognition.
- Improve intent labels, the tab layout and the initially collapsed help section.
- Restore the card after Home Assistant temporarily disconnects and retain its styles when the dashboard remounts it.
- Keep the card visible when Home Assistant rearranges dashboard columns after a window resize.
- Keep editor input and focus while the initial sentence list loads, and clear the previous editor draft when the signed-in account changes.

## 5.1.0 (2026-10-15)

- Keep the voice-command and local-pattern fields readable in narrow cards by wrapping their actions instead of squeezing the input.
- Follow Home Assistant’s UI language in the card configuration editor while preserving the focused draft and the separate Assist language setting.
- Show partial YAML imports with failed entry reasons and retry only unsaved rows after checking the stored list. Serialize retries from the first read through save and reload.
- Replace old import results and retry queues when new input contains no recognized sentences.
- Keep missing or malformed Assist responses unconfirmed, preserve the command draft and warn before a conscious retry.
- Review a local JSON report of the latest import and Assist outcomes before saving; exclude phrases, slots, identifiers, raw configuration and responses. Keep existing YAML generation and clipboard actions.
- Preserve keyboard navigation, all tabs and actions in narrow cards, with Polish and English status labels.

## 5.0.16 (2026-10-08)

- Save Title and Language edits through Home Assistant’s `config-changed` event while preserving other card settings.
- Clarify that the optional response field is an existing Assist response key; correct documentation about YAML sidecars.

- Display configured language text with one HTML escape pass in sentence guidance, directory examples and generated YAML placeholders. Preserve HTML escaping at every insertion point.
- Add browser DOM regression tests for hostile stored sentence content, editor/export textareas and configured language values.

## 5.0.15 (2026-10-07)

- Register one versioned Lovelace resource in storage mode and an administrator sidebar panel; preserve existing external resources, clean up owned UI on unload, and retain the YAML-mode frontend fallback. Require Home Assistant 2025.2; use its bundled PyYAML.
- Serialize internal file operations across executor threads and config-entry reload. Reject stale update/delete revisions and retain conflicting drafts. Independent external file editors are outside the atomic check/write guarantee.
- Write YAML atomically and recover stable IDs after interrupted YAML/metadata writes. Retain unchanged IDs after manual reordering, preserve legacy IDs, and support intent names containing colons. Metadata contains fingerprints and IDs, without copied sentence text.
- Exclude symlinks escaping the sentence directory; clear private drafts and invalidate pending responses after role/account changes or disconnect. Hide privileged editing/import/delete controls for household users.
- Preserve editor, import and action drafts, dynamic slots, focus and selection across ordinary PL/EN language changes. Fill the editor correctly after rendering and preserve quoted content when importing the card’s own export.
- Make list search work for phrases, intents and responses. Show read errors with Retry, give household users accurate empty-list guidance, and bind persistent navigation/retry handlers once.
- Wrap buttons and slot fields within narrow cards, including Sections cards inside wide windows.
- Display real Assist error responses as failed tests and use Home Assistant’s selected language.
- Connect Custom Actions Generate YAML and Copy. Generate safely quoted automation YAML locally, validate service/entity identifiers, invalidate stale output after edits, and report clipboard refusal accurately. Generation never calls a service or saves an automation.
- Show dismissible support links only to administrators, with `show_support: false` available.

## 5.0.14 (2026-08-28)

- Isolation: Bento CSS is component-local and cannot be captured from `window.HAToolsBentoCSS` by load order.
- Isolation: removed the document-wide sibling-card injector and shared global escape-helper references.
- Security: card and editor use local String-before-escape helpers.
- Tests: block regressions in both packaged UI paths.
- Security: restrict `ha_sentence_manager.reload` to Home Assistant administrators.

## 5.0.13 (2026-08-21)

- Security: escaped exported YAML before placing it in a textarea and escaped the configured language in all generated markup.
- Compatibility: raised the Home Assistant floor to 2024.7 for the static-path and config-flow APIs used at import/setup time.
- Performance: moved the bundled-card filesystem stat off the event loop.

## 5.0.12 (2026-08-20)

- Security: reject traversal components and symlink escapes before sentence or
  metadata paths are read, written, or removed outside `custom_sentences/`.
- Security: escape source filenames, category names, intent attributes, and
  language values before interpolating them into the bundled card's HTML.

## 5.0.11 (2026-07-18)

- Fix (UI): the small accent dot before section titles no longer detaches from the title text (it was pushed to the opposite edge by the header's flex space-between); it is now pinned next to the title.

## 5.0.10 (2026-07-17)

- Fix (UI): responsive tab bar — tabs stretch to fill the card width and wrap on narrow layouts instead of being pinned to content width and clipped (shared HA Tools tab styling).

## 5.0.10 (2026-07-17)

- Fix (UI): responsive tab bar — tabs stretch to fill the card width and wrap on narrow layouts instead of being pinned to content width and clipped (shared HA Tools tab styling).

## 5.0.8 (2026-07-12)

- Fix: manifest version for the card cache-bust URL is now read through HA's
  integration loader instead of a blocking `open()` inside the event loop
  (removes the "Detected blocking call" warning on setup).

## [5.0.7] - 2026-07-12

- Fix: the card now checks the `{"ok": false}` result from the `update` and `delete` websocket commands and shows an error toast (EN/PL) instead of reporting a false success when the server could not find the sentence.
- Fix: corrected the stale `websocket_api.py` docstring — `list` is an open read command; only `create`/`update`/`delete`/`reload` are admin-only.
- Chore: removed the `country` key from `hacs.json` — it hid the repository from HACS users outside PL/GB/US/DE.
- Chore: aligned card JS version header with `manifest.json` (5.0.7).

## [5.0.6] - 2026-07-12

- Fix: the card now renders for non-admin Home Assistant users — the read-only `list` websocket command no longer requires admin. Mutations (`create`/`update`/`delete`/`reload`) stay admin-only (they modify HA conversation config).

## [5.0.5] - 2026-06-15

- Theme: dark/light now follows the active Home Assistant theme (luminance of --card-background-color) instead of OS prefers-color-scheme.


## [5.0.4] - 2026-06-15

- Theme: dark/light now follows the active Home Assistant theme (luminance of --card-background-color) instead of OS prefers-color-scheme.


## [5.0.3] - 2026-06-15

- Theme: dark/light now follows the active Home Assistant theme (luminance of --card-background-color) instead of OS prefers-color-scheme.


## [5.0.2] - 2026-06-15

- Theme: dark/light now follows the active Home Assistant theme (luminance of --card-background-color) instead of OS prefers-color-scheme.

## [5.0.1] - 2026-06-13

### Added
- getGridOptions() for sections (grid) layout sizing.

## 5.0.0 — 2026-05-13

**Breaking architectural rewrite.** The card no longer stores sentences in browser `localStorage`. Persistence is now handled by a bundled Python integration that writes sentences as YAML into Home Assistant's official `custom_sentences/<language>/` directory.

### Added
- `custom_components/ha_sentence_manager/` Python integration with `config_flow` setup.
- WebSocket API: `ha_sentence_manager/list`, `/create`, `/update`, `/delete`, `/reload`.
- Multi-language storage: each sentence is written to `custom_sentences/<lang>/ha_sentence_manager_<intent>.yaml`.
- Automatic `conversation.reload` after every create / update / delete.

### Removed
- Browser `localStorage` persistence for sentences (all CRUD now goes through the integration's WS API).
- False README claim about `frontend/set_user_data` cross-device persistence (the API was never used and is not the right API for application data anyway).
- Google Fonts CDN imports for Inter / JetBrains Mono. The card now uses the system font stack (`-apple-system`, `BlinkMacSystemFont`, `Segoe UI`, etc.), so it makes no external network calls.

### Migration
- Existing 4.x browser-saved sentences are **not** auto-migrated. Use 4.x's "Export YAML" tab before upgrading if you need to keep them.

## 4.0.0 — 2026-05-10
- HA Tools monorepo split — sentence manager extracted into its own HACS-installable repo.

## 3.x and earlier
- Pre-split history available in the original `MacSiem/ha-tools` repository.
