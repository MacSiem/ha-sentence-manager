# HA Sentence Manager

![Sentence Manager — your Assist sentences in one place](banner.png)


<!-- marketing-gallery -->
<p align="center">
  <a href="docs/screenshots/marketing/showcase-01.jpg"><img src="docs/screenshots/marketing/showcase-01-800.jpg" alt="Your Assist sentences in one place" width="400"></a>
  <a href="docs/screenshots/marketing/showcase-02.jpg"><img src="docs/screenshots/marketing/showcase-02-800.jpg" alt="Test a phrase safely" width="400"></a><br>
  <a href="docs/screenshots/marketing/showcase-03.jpg"><img src="docs/screenshots/marketing/showcase-03-800.jpg" alt="Your custom sentences" width="400"></a>
  <a href="docs/screenshots/marketing/showcase-04.jpg"><img src="docs/screenshots/marketing/showcase-04-800.jpg" alt="From phrase to action" width="400"></a>
</p>
<!-- /marketing-gallery -->

Manage Home Assistant Assist custom sentences (intents, slots, responses) from a Lovelace card. Sentences are persisted server-side in Home Assistant's official `custom_sentences/<language>/` directory by a bundled Python integration — not in browser storage.

[![Home Assistant](https://img.shields.io/badge/Home%20Assistant-2025.2+-blue.svg?logo=homeassistant)](https://www.home-assistant.io/) [![License](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE) [![Version](https://img.shields.io/github/v/release/MacSiem/ha-sentence-manager)](https://github.com/MacSiem/ha-sentence-manager/releases)

Current version: **5.4.3**. Requires Home Assistant 2025.2 or later. Version 5.4.0 added small card sizes for dashboards (see [Card sizes](#card-sizes)) and sentence validation sensors; 5.4.1 refines the full-card window and the sidebar panel on phones; 5.4.2 adds repairs that say what to do, Undo after a deletion and protection against double taps; 5.4.3 makes export and import complete and free of duplicates, keeps the services available after a failed setup or while the integration is unloaded (see [Services, entities and events](#services-entities-and-events)) and recovers cleanly from a failed setup.

## How it works

**Short version: install the integration, add the card, edit sentences.**

1. **Server-side storage.** Every sentence is one entry in a YAML file at `<config>/custom_sentences/<lang>/ha_sentence_manager_<intent>.yaml` — HA's own location for Assist custom sentences, so it's covered by standard HA backups and shared across every browser/device.
2. **The card is bundled and auto-registered.** The integration serves `ha-sentence-manager.js`, registers one Lovelace resource in storage mode and an administrator-only sidebar panel. YAML mode uses Home Assistant's frontend fallback.
3. **Stable ids without polluting the schema.** Each entry gets an opaque id tracked in a sidecar `.ha_sentence_manager_<intent>.meta.yaml` file. Keep the YAML and sidecar together in backups. Fingerprints retain IDs for unchanged rows after manual reordering; missing sidecars receive new IDs. Before/after metadata snapshots recover the matching IDs if a write stops before or after the main YAML replacement. The main YAML contains only Home Assistant sentence definitions. Treat IDs as opaque; new IDs also support intent names containing colons, while existing IDs remain valid.
4. **Auto-reload.** After a successful create/update/delete, the card requests `conversation.reload` without a HA restart. A completed reload request does not verify that Assist recognizes every sentence; use the Test tab to check a phrase.
5. **Reading follows the access option, writing is admin-only.** By default every household account can browse the saved sentences; an administrator can restrict reading to selected accounts (see [Quick start](#quick-start)). `create` / `update` / `delete` / `reload` and the integration services require an administrator because they change HA's conversation configuration on disk.
6. **Concurrent edits are checked.** The card sends the YAML file revision with update/delete requests. If the file changed after you opened the card, the server rejects the stale request, and the card refreshes the list so you can review the newer text and try again. The card sends only the fields you changed; if the same field was also changed elsewhere, it saves nothing and tells you. Writes use a temporary file and atomic replace, keeping the previous YAML intact if serialization fails.

### What is automatic vs. manual

| Automatic | Manual |
|---|---|
| Card JS registration (one owned resource in storage mode) | Adding the integration once (Settings → Devices & services) |
| Browsing/searching sentences — household accounts by default, restrictable by an administrator | Creating, editing, and deleting sentences — admin accounts only |
| Card requests `conversation.reload` after a successful create/update/delete | Calling `ha_sentence_manager.reload` manually (e.g. after hand-editing a YAML file) |
| Stable per-entry ids via sidecar `.meta.yaml` files | Checking which intent a phrase matches in the Test tab (nothing is executed) |

## Import and Assist results in 5.1

A YAML import reports how many entries were saved and lists the entries that were not saved, each with a reason. A partial import stays **Partial**. Every import reads the stored list first and only adds entries: an entry that is already saved is skipped, and a saved entry with the same phrase but other phrases, slots or response is left unchanged and named in the result. If the stored list cannot be read, nothing is saved. **Retry unsaved entries only** does the same for the remaining entries, so an entry saved before a lost reply is not created again. Pasting new input with no recognized sentences clears the previous result and retry queue. Row ordinals are imported entries, not YAML line numbers.

Since 5.3.1, Assist tests only check the match and never execute the command. A match is **Success**, the closest intent with unmatched slots is **Partial**, and no match is **Error**. A missing or malformed reply is **Unconfirmed**, the command draft stays available and **Check again** repeats only the match check.

The **Results report** in Import/Export lets you review a local JSON file before saving it. It contains the latest available import and Assist outcomes from the current session: status, counts, controlled failed-row reasons and list/reload outcomes. It excludes phrases, slots, responses, identifiers, timestamps, raw errors and YAML. It is neither operation history nor a sentence backup; the existing YAML generation and clipboard actions remain available for complete sentence content.

The configuration editor follows Home Assistant’s UI language. Its Language field controls sentence/Assist configuration and does not change the UI language of Home Assistant.

## Screenshots

| Light | Dark |
|---|---|
| ![Sentences tab, light theme](docs/screenshots/card-sentences-light-5.4.3.png) | ![Sentences tab, dark theme](docs/screenshots/card-sentences-dark-5.4.3.png) |

*Sentences tab, captured on version 5.4.3 with synthetic demonstration phrases. Intent headings also show a readable label, for example “Light: set (HassLightSet)”. The card follows the Home Assistant theme.*

![Partial import with an entry that was not saved and a results report](docs/screenshots/card-partial-import-5.4.3.png)

*Import/Export tab, captured on version 5.4.3: two of three synthetic entries saved; the entry that was not saved stays visible for review and retry. These screenshots do not contain household data.*

## Installation

1. Open HACS → Integrations and search for **HA Sentence Manager** in the default catalog.
2. Install **HA Sentence Manager** and **restart Home Assistant**.
3. **Settings → Devices & services → Add integration → HA Sentence Manager.**
4. Administrators can open **Sentence Manager** in the sidebar. On a phone, or with the sidebar hidden, the panel shows the Home Assistant toolbar with the menu button and the title. The Lovelace card is registered automatically — add `type: custom:ha-sentence-manager` to a dashboard if preferred.

If it is absent from your HACS catalog, refresh HACS or add `https://github.com/MacSiem/ha-sentence-manager` under **Custom repositories** with category **Integration**.

If you previously installed v4 as a Lovelace plugin, the integration preserves that existing resource to avoid loading the element twice. To migrate to the bundled card, remove the old `/local/community/ha-sentence-manager/ha-sentence-manager.js` resource entry under *Dashboards → Resources* — it's superseded by the integration-served `/ha_sentence_manager/ha-sentence-manager.js`.

## Upgrade from 5.1.x

Home Assistant 2025.2 or later is required. Back up `custom_sentences/`, including dot-prefixed metadata files, then update the integration through HACS and restart Home Assistant to load the new Python modules. Existing sentence definitions and legacy IDs are retained. Refresh the browser after restart; the owned resource uses a versioned URL. Existing external card resources are preserved and must be migrated explicitly if they still point to an older card.

To roll back to 5.1.1, install that version through HACS, then stop Home Assistant before changing files. Preserve the current `custom_sentences/` directory as a separate backup, including each sentence YAML and its matching dot-prefixed `.ha_sentence_manager_*.meta.yaml` sidecar. Restore the matching pre-upgrade YAML and sidecars together if reverting data is necessary, then start Home Assistant. Refresh the browser and verify the resource and your sentences. Restoring the earlier backup also reverts later sentence edits; keep the current backup for recovery.

Keep `<config>/custom_sentences/` as a real directory inside the Home Assistant configuration. If the current directory is a symbolic link, back up its target and move the sentences and dot-prefixed metadata into a real directory before upgrading.

The server serializes its own executor operations, including writes pending across config-entry reload. Revision checks detect files changed since the last read. They do not provide an atomic compare-and-swap guarantee against an independent process editing files during the check/write interval; avoid simultaneous external file writes. If a stale edit is rejected, reload and review the newer text before saving again.

## Quick start

```yaml
type: custom:ha-sentence-manager
```

The visual card editor can select and order the tabs, choose the default tab, set the Assist language and hide the help panel. The corresponding YAML options are `tabs`, `default_tab`, `language` and `show_help`; an empty `language` uses the Home Assistant language. With the default configuration, the card shows all six tabs and opens **HA Sentences**; household members do not get the **Editor** tab, because editing needs an administrator. On a phone or in a narrow column the tabs wrap into even rows. If the selected default is hidden, the first enabled tab opens. `show_support: false` hides the administrator support link.

The list searches phrases, intent names and responses. A failed read shows an error with Retry rather than an empty list. Household users can view and export saved sentences by default. Under **Settings → Devices & services → HA Sentence Manager → Configure**, an administrator can restrict access to selected household accounts or leave the selection empty for administrator-only access. The card updates after the access changes. Creating, editing, deleting, importing and reloading saved sentences require an administrator.

The **Managed sentence entries** sensor counts saved entries. An entry can contain multiple phrases. The sensor is unavailable while reading fails or household access is restricted. The **Last sentence change** sensor shows when an entry was last created, changed or deleted through the card, the services or the WebSocket API (hand edits of the YAML files are not tracked); it follows the same access rule. The **Reload sentences** button reloads Assist sentences on demand and requires an administrator. The validation sensors are described under [Services, entities and events](#services-entities-and-events). All of them belong to the **HA Sentence Manager** device.

## Card sizes

Without `variant` the card is the full Sentence Manager described below, exactly as before. For a dashboard row of small buttons choose a smaller size; a tap opens the full Sentence Manager in a window and never enlarges the card in place. The window shows the title once in its own header, keeps keyboard focus inside until it is closed with the close button, Esc or the browser back button, and then returns focus to the card.

| `variant` | Sections grid | Shows |
|---|---|---|
| `button` | 6 × 1 (min 3 columns) | Icon, name and the number of sentences; the validation result and the last change when there is room; a round reload button for administrators |
| `tile` | 6 × 1 (min 3 columns, up to 2 rows) | Icon, name, the number of sentences, the validation result and the time of the last change |
| `compact` | 12 columns, height to fit (min 2 rows) | Name, the number of sentences, a summary line and the reload action. On a narrow card (about half the width of a phone) only the number of sentences (or **No data** / **Not set up**), without the name; a name you set yourself stays, shortened when there is no room for it, and goes only on a very narrow card |
| `full` | 12 columns | The full Sentence Manager |

The value is the number of saved sentence entries, the same rows as on the Sentences tab; one entry can hold several phrases. Validation errors are shown as a separate part, for example `12 sentences · 2 validation errors`, and are never added to the number of sentences. The colour is red only when Assist cannot load a saved sentence or file, green when the saved sentences were checked without errors, and neutral when the validation sensors are not available. On very narrow cards (3 columns) only the number and a state icon are shown; the full breakdown is always in the tooltip and the screen reader label.

The small sizes read the integration's sensors, so every household member sees them without any administrator request. When an administrator restricts reading under **Configure**, the sensors become unavailable and the small sizes show **No data**. Without the integration they show **Not set up**. **Reload sentences** appears only for administrators. It calls `ha_sentence_manager.reload`, asks for confirmation first because voice commands then use the sentence files as they are now, and shows whether the reload worked.

A small button next to bubble or Mushroom buttons:

```yaml
type: custom:ha-sentence-manager
variant: button
appearance: pill
grid_options:
  columns: 3
  rows: 1
```

A tile that opens the Test tab first:

```yaml
type: custom:ha-sentence-manager
variant: tile
tabs: [ha-sentences, test]
default_tab: test
```

Layout options (all optional, also in the visual editor):

| Option | Values | Default |
|---|---|---|
| `variant` | `button`, `tile`, `compact`, `full` | full card |
| `tabs` | list of `ha-sentences`, `editor`, `list`, `test`, `export`, `actions` | all six |
| `default_tab` | one of the visible tabs | `ha-sentences` |
| `language` | an Assist language code such as `en` or `pl` | Home Assistant language |
| `show_header` / `show_help` / `show_support` | `true` / `false` | `true` |
| `appearance` | `card`, `flat`, `pill` | `card` |
| `accent` | `state` (green / red / neutral), `theme` | `state` |
| `icon`, `name` | an `mdi:` icon, text | text box icon, "Sentences" |
| `show_icon` / `show_name` / `show_state` | `true` / `false` | `true` |
| `tap_target` | `full`, `more-info` (with `tap_entity`), `navigate` (with `navigation_path`) | `full` |
| `hold_action` / `double_tap_action` | `none`, `full`, `more-info`, `navigate` | `none` |
| `quick_actions` | `[reload]` or `[]` | `[reload]` |

`show_header: false` hides the title row of the full card. Small sizes use Home Assistant theme variables; `--ha-tools-card-background`, `--ha-tools-card-radius`, `--ha-tools-card-box-shadow`, `--ha-tools-accent`, `--ha-tools-icon-background`, `--ha-tools-icon-color` and `--ha-tools-pill-height` override them per card or theme. An invalid layout option shows Home Assistant's configuration error for the card; the options that existed before 5.4.0 keep falling back to their defaults.

## Card tabs

| Tab | What it does |
|---|---|
| **HA Sentences** (default) | Reads everything persisted via the integration and groups it by intent and by a guessed category (Lighting, Climate, Media, Covers, Security, Scenes, Other). |
| **Editor** | Form to create or edit a sentence: trigger phrase, intent name, slots, HA response key, with quick-fill templates (Lights, Climate, Media, Covers, Locks, Scenes). |
| **Sentences** | Searchable flat list of every persisted entry with Edit/Delete actions. After a deletion, **Undo** restores the whole entry for 30 seconds, also the fields you added to it in the file by hand. |
| **Test** | Asks Home Assistant's built-in Assist debug command (`conversation/agent/homeassistant/debug`) what the typed phrase matches: intent, slots, target entities, the matched sentence template and whether it is a built-in sentence, a custom sentence (with its file) or an automation sentence trigger. Nothing is executed: lights, locks and automations stay untouched. |
| **Import/Export** | Exports the currently loaded sentences as a YAML text block, or bulk-imports pasted YAML (each parsed row is created individually through the same admin-only `create` command as the Editor tab). |
| **Custom Actions** | A reference table of built-in HA Assist intents plus a form that generates automation YAML with one or two sentence triggers. Paste the result into the YAML editor of a new HA automation. A service is required; an entity target is optional. Generation and clipboard copying stay in the browser and never call a service or save an automation. Draft edits invalidate the old generated output. |

Import/Export uses the card's `custom_sentences` list format, not an arbitrary Home Assistant configuration file. The export holds the language, all phrases, intent, slots and response of every entry and is read back unchanged, including quotes, colons, `#`, emoji and line breaks. Exports from versions before 5.4.3 hold only the first phrase and no language; they still import, in Home Assistant's language. YAML that cannot be read exactly (for example with anchors, type tags such as `!!int`, or an unclosed quote) is refused with the line number. Unquoted slot values have the type Home Assistant gives them (`012` is 10, `12:30` is 750, `1e3` is text), so quote a value that has to stay text; dates, `.inf`, `.nan` and whole numbers beyond 2^53 are saved as text. A browser does not tell `1.0` from `1`, so `1.0` is imported as `1`. In a pasted Home Assistant file, an intent that cannot be read is counted as an error in the result. The HA Sentences tab separately reads the integration's persisted Assist definitions.

## Services, entities and events

All services are administrator-only when a user calls them (an inactive or non-administrator account is refused); automations and scripts may call them. They use the same storage and validation as the card. After a successful create, update or delete they reload Assist sentences unless you set `reload: false`.

| Service | Description |
|---|---|
| `ha_sentence_manager.create_sentence` | Saves a new entry from `language`, `intent`, `sentences` and optional `slots` (text, numbers or lists) and `response`. Returns `{id}` when called with `response_variable`. |
| `ha_sentence_manager.update_sentence` | Replaces `sentences`, `slots` and/or `response` of `sentence_id`. The language and intent stay the same. Optional `revision` (from `list_sentences`) rejects the change if the file changed since that read. |
| `ha_sentence_manager.delete_sentence` | Deletes `sentence_id`; optional `revision` as above. |
| `ha_sentence_manager.list_sentences` | Returns `{sentences: [...]}` with `id`, `language`, `intent`, `sentences`, `slots`, `response` and `revision` for each entry; optional `language` filter. Response only. Called from an automation or script (no user) it returns only `id`, `language`, `intent` and `revision`, without phrases, slots and responses. |
| `ha_sentence_manager.reload` | Asks the `conversation` integration to reload custom sentence YAML files, for example after hand-editing a file or after several changes with `reload: false`. |

Slot values are saved with the type you give: `level: 50` is a number, `level: "50"` is text, also when `update_sentence` replaces a number. In `list_sentences`, `slots` always shows text; an entry with other types also has `slot_values` with the original values.

The services stay available when the integration failed to start, also after a restart, and when you disable or remove it while Home Assistant is running; calling one then fails with a message that says what to do. If you restart Home Assistant while the integration is disabled or removed, Home Assistant does not load it: the services are missing, and automations that use them are reported as using an unknown action until you enable or add the integration again.

Every sentence is checked with the same template parser Assist uses before anything is saved. An empty sentence or a template with an unclosed `(`, `[`, `{` or `<` is rejected with an error (`blank_sentence` or `invalid_sentence_template`) and the file is left unchanged, so one bad phrase cannot stop Assist from understanding the other sentences in that language. The card shows the same message in English or Polish. Sentences that are already in a file are not rechecked.

| Entity (default English ID) | Description |
|---|---|
| `sensor.ha_sentence_manager_managed_sentence_entries` | Number of saved entries. |
| `sensor.ha_sentence_manager_last_sentence_change` | Time of the last saved create, update or delete. |
| `button.ha_sentence_manager_reload_sentences` | Reloads Assist sentences (administrators only). |
| `binary_sensor.ha_sentence_manager_sentence_validation_problem` | On when Assist cannot load a saved sentence or one of the managed files. |
| `sensor.ha_sentence_manager_sentence_validation_errors` | Diagnostic: number of saved sentences or managed files Assist cannot load. Its attributes split the count by kind (`unreadable_file`, `invalid_structure`, `blank_sentence`, `invalid_sentence_template`). |

Your entity IDs can differ; check them under **Settings → Devices & services → HA Sentence Manager**.

The validation sensors check the managed `ha_sentence_manager_*.yaml` files the way Assist loads them, every minute and after every saved change, so a hand edit that breaks a file shows up without opening the card. They report counts only, never phrases, intents or file names. One error can stop Assist from understanding every sentence in that language, so treat any error as a problem. The entry and error counters have a measurement state class, so Home Assistant keeps long-term statistics for them. Like the entry counter, the validation sensors are unavailable while an administrator restricts household reading. Entities created by 5.3 keep their entity and unique IDs.

Two repairs appear under **Settings → System → Repairs** only when you have to act, and disappear by themselves once the next check passes:

- **Assist cannot load some saved sentences**: counts the problems by kind and says how to fix them (correct or delete the entries, or fix a hand-edited `ha_sentence_manager_*.yaml` file, then press **Reload sentences**). Unlike the sensors it is also shown while household reading is restricted, because it is only visible to administrators.
- **Sentence Manager cannot read the custom_sentences folder**: the folder is a symlink, which is not followed for safety, or Home Assistant cannot read it. Make it a normal readable folder and press **Reload sentences**.

Both carry counts only, never phrases, intents or file paths.

The integration's diagnostics download contains the version, whether household reading is open, the number of selected accounts, the counts and the validation counts by kind, with no sentences, intents, account names or file paths.

Every saved change fires the `ha_sentence_manager_changed` event with `action` (`create`, `update` or `delete`), `sentence_id`, `language` and `intent`. The event context carries the user who made the change. Phrases, slots and responses are not included.

## Automations

Notify when someone changes the custom sentences:

```yaml
automation:
  - alias: "Custom sentences changed"
    triggers:
      - trigger: event
        event_type: ha_sentence_manager_changed
    actions:
      - action: persistent_notification.create
        data:
          title: "Custom sentences changed"
          message: >-
            {{ trigger.event.data.action }}: {{ trigger.event.data.intent }}
            ({{ trigger.event.data.language }})
```

Add a phrase from a script and keep its ID:

```yaml
script:
  add_movie_time_sentence:
    alias: "Add the movie time sentence"
    sequence:
      - action: ha_sentence_manager.create_sentence
        data:
          language: en
          intent: HassTurnOn
          sentences:
            - "[it's] movie time"
          slots:
            name: "Living Room Lamp"
        response_variable: created
      - action: persistent_notification.create
        data:
          message: "Saved sentence {{ created.id }}"
```

Remove every saved `HassTurnOn` entry in English, then reload once:

```yaml
script:
  remove_turn_on_sentences:
    alias: "Remove saved turn-on sentences"
    sequence:
      - action: ha_sentence_manager.list_sentences
        data:
          language: en
        response_variable: saved
      - repeat:
          for_each: >-
            {{ saved.sentences | selectattr('intent', 'eq', 'HassTurnOn')
               | map(attribute='id') | list }}
          sequence:
            - action: ha_sentence_manager.delete_sentence
              data:
                sentence_id: "{{ repeat.item }}"
                reload: false
      - action: ha_sentence_manager.reload
```

## WebSocket API

Consumed by the bundled card; useful if you're scripting against it directly.

| Command | Access | Description |
|---|---|---|
| `ha_sentence_manager/list` | Administrators and accounts allowed by the read-access option | Returns every persisted sentence, each `{id, language, intent, sentences, slots, response}`. Includes a `revision` digest; optional `language` filter. |
| `ha_sentence_manager/create` | Admin | Creates an entry from `{language, intent, sentences, slots, response}`, returns `{id}`. With `undo_of` (the ID of an entry deleted a moment ago) the whole entry comes back as it was in the file; `restored` in the reply says whether it did. |
| `ha_sentence_manager/update` | Admin | Patches `sentences` / `slots` / `response` on `sentence_id` via `patch`, with the last-read `revision`; returns `{ok}`. A slot value sent as the text of the saved value keeps its saved type (`"50"` over a saved `50` stays `50`), because the card shows slots as text. |
| `ha_sentence_manager/delete` | Admin | Removes `sentence_id` using the last-read `revision` (and its file, if nothing else is in it: lists, expansion rules and other keys written by hand stay); returns `{ok}`, with `undo: true` when the entry can be restored. |
| `ha_sentence_manager/reload` | Admin | Calls `conversation.reload`; returns `{ok: true}` when the request completes without an exception, or a WebSocket error if it fails. This does not verify Assist recognition. |

Create and update reject an empty or unparsable sentence template with the `invalid_payload` error code; the error carries `translation_key` (`blank_sentence` or `invalid_sentence_template`) and the offending sentence in `translation_placeholders`.

A persisted entry becomes a plain HA `custom_sentences` YAML file — for example, `ha_sentence_manager/create` with `{language: "en", intent: "HassLightSet", sentences: ["Turn on the {area} lights"], slots: {area: "string"}, response: "default"}` is written to `custom_sentences/en/ha_sentence_manager_HassLightSet.yaml` as:

```yaml
language: en
intents:
  HassLightSet:
    data:
      - sentences:
          - "Turn on the {area} lights"
        slots:
          area: string
        response: "default"
```

with a sidecar `.ha_sentence_manager_HassLightSet.meta.yaml` holding the matching `ids` list.

`response` is the key of an existing Assist intent response, such as `default`; it is not spoken text or a template definition. Home Assistant resolves it through `responses.intents[<intent>][<key>]`. Leave it empty to use the intent handler’s normal response. This integration does not create response mappings or register intent handlers: a custom intent requires an existing handler or `intent_script`. Sidecar YAML is also read by the HA sentence loader; its current metadata keys are ignored by the intent parser.

## Upgrade notes (4.x → 5.0)

5.0 is a clean break:

- Sentences saved in browser `localStorage` by 4.x are **not** auto-migrated. Export via the "Export" tab in a 4.x instance first if you need to keep them.
- The card resource URL changed from `/local/community/ha-sentence-manager/ha-sentence-manager.js` to `/ha_sentence_manager/ha-sentence-manager.js`. Remove the old resource entry if migrating from v4.
- v4's "auto-detect intents" path issued real `conversation/process` calls with hardcoded sentences just to enumerate intents — that fired real automations as a side effect. v5's "HA Sentences" tab reads straight from what the integration has persisted instead.

## FAQ

**Can non-admin users see this card?**
Yes, by default. Household accounts can browse and search saved sentences unless an administrator restricts reading under **Settings → Devices & services → HA Sentence Manager → Configure**; restricted accounts see a notice instead of the list. The `create`, `update`, `delete`, and `reload` WebSocket commands are admin-only — a non-admin who tries to save an edit gets a permission error from Home Assistant. Household members do not get the Editor tab; on the Sentences list and in Import/Export they see Edit, Delete and Import greyed, with the reason above them. Home Assistant independently enforces permissions on every mutation request. A role or account change clears the old draft and invalidates pending reads; ordinary language changes preserve drafts, slots, focus and selection.

**Where are my sentences stored?**
As plain YAML under `<config>/custom_sentences/<language>/`, one file per `(language, intent)` pair — the same location Home Assistant's own Assist reads. They're included in any standard HA config backup.

**Does the "Test" tab really talk to Assist?**
Yes — it asks Home Assistant's own Assist agent which intent and sentence the phrase matches, using the same matching as a spoken command. It does not run the command, so it shows no spoken response and never changes anything in your home. If Home Assistant does not offer this match-only check, the test is refused instead of being executed.

**Does this send data anywhere?**
No. The bundled JS makes no `fetch`/`XMLHttpRequest`/external calls — everything goes through `hass.callWS` against your own Home Assistant instance. The only outbound links in the UI are the optional Buy Me a Coffee / PayPal buttons, which only fire if you click them. No telemetry, no analytics, no CDN-hosted assets.

**What does the card use browser storage for, then?**
Two UI-only preferences: whether the tip banner has been dismissed, and whether the donation banner has been dismissed. Never for sentence data — that always lives in Home Assistant storage.

**What if I tap Save or Delete twice?**
One tap sends one request: Save, Delete, Import and Undo ignore a second tap while the first one is still running. After a deletion, **Undo** stays available for 30 seconds and saves the whole entry again, also the fields you added to it in the file by hand, such as `requires_context` (it gets a new ID and goes to the end of its list). If the integration was reloaded in the meantime, only the phrases, slots and response come back, and the card says so. The offer ends when you switch account or lose administrator rights.

## Changelog

See [CHANGELOG.md](CHANGELOG.md).

## Support

If this tool makes your Home Assistant life easier, consider supporting development:

- [Buy Me a Coffee](https://buymeacoffee.com/macsiem)
- [PayPal](https://www.paypal.com/donate/?hosted_button_id=Y967H4PLRBN8W)

The card shows a small support link to administrators. It can be dismissed in the browser or hidden with `show_support: false` in the card configuration.

## License

MIT — see [LICENSE](LICENSE).

## Privacy and data

Custom sentences and associated YAML are stored on your Home Assistant server. They can contain entity names and household routines. Back up authored sentences before changes and redact YAML, utterances and entity identifiers before sharing reports.

See [SECURITY.md](SECURITY.md) for safe vulnerability reporting and [NOTICE](NOTICE) for licensing notices.
