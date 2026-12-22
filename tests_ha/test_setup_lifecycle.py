"""Services without a loaded entry, and cleanup after a setup that fails."""

from __future__ import annotations

from unittest.mock import patch

import pytest
from homeassistant.auth.const import GROUP_ID_USER
from homeassistant.components import frontend
from homeassistant.config_entries import ConfigEntries, ConfigEntryState
from homeassistant.core import Context, HomeAssistant
from homeassistant.exceptions import ServiceValidationError, Unauthorized
from homeassistant.helpers import entity_platform, issue_registry as ir
from homeassistant.helpers.dispatcher import DATA_DISPATCHER
from homeassistant.setup import async_setup_component
from pytest_homeassistant_custom_component.common import MockConfigEntry, MockUser

from custom_components.ha_sentence_manager.const import (
    CARD_URL,
    DOMAIN,
    PANEL_URL_PATH,
    SIGNAL_SENTENCES_CHANGED,
)

PACKAGE = f"custom_components.{DOMAIN}"
CALLS = (
    ("reload", {}, False),
    ("list_sentences", {}, True),
    ("create_sentence", {"language": "en", "intent": "HassTurnOn", "sentences": ["x"]}, False),
    ("update_sentence", {"sentence_id": "en:HassTurnOn:v2_00000000", "response": "x"}, False),
    ("delete_sentence", {"sentence_id": "en:HassTurnOn:v2_00000000"}, False),
)


@pytest.fixture
async def base(hass: HomeAssistant, tmp_path):
    hass.config.config_dir = str(tmp_path)
    for component in ("homeassistant", "http", "frontend", "lovelace"):
        assert await async_setup_component(hass, component, {})


def _entry(hass: HomeAssistant) -> MockConfigEntry:
    entry = MockConfigEntry(domain=DOMAIN, unique_id=DOMAIN, title="HA Sentence Manager")
    entry.add_to_hass(hass)
    return entry


async def _assert_not_loaded_errors(hass: HomeAssistant, user=None) -> None:
    for service, data, response in CALLS:
        assert hass.services.has_service(DOMAIN, service), service
        with pytest.raises(ServiceValidationError) as err:
            await hass.services.async_call(
                DOMAIN, service, data, blocking=True, return_response=response,
                context=Context(user_id=user.id) if user else None,
            )
        assert (err.value.translation_domain, err.value.translation_key) == (DOMAIN, "not_loaded")


async def test_services_exist_without_an_entry_and_after_unload(hass, base, hass_admin_user):
    assert await async_setup_component(hass, DOMAIN, {})
    await _assert_not_loaded_errors(hass)
    await _assert_not_loaded_errors(hass, hass_admin_user)

    group = await hass.auth.async_get_group(GROUP_ID_USER)
    member = MockUser(groups=[group]).add_to_hass(hass)
    for service, data, response in CALLS:
        with pytest.raises(Unauthorized):
            await hass.services.async_call(
                DOMAIN, service, data, blocking=True, return_response=response,
                context=Context(user_id=member.id),
            )

    entry = _entry(hass)
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    listed = await hass.services.async_call(
        DOMAIN, "list_sentences", {}, blocking=True, return_response=True
    )
    assert listed == {"sentences": []}

    assert await hass.config_entries.async_unload(entry.entry_id)
    await _assert_not_loaded_errors(hass)


def _card_urls(hass: HomeAssistant) -> list[str]:
    return [item["url"] for item in hass.data["lovelace"].resources.async_items()]


def _platforms(hass: HomeAssistant, entry: MockConfigEntry) -> list[str]:
    return sorted(
        platform.domain
        for platform in entity_platform.async_get_platforms(hass, DOMAIN)
        if platform.config_entry is entry and platform.entities
    )


def _failure(step: str):
    """Make one setup step fail, after it did its work where that is possible."""
    if step == "platforms":
        original = ConfigEntries.async_forward_entry_setups
        done: list[str] = []

        async def forward(self, entry, platforms):
            await original(self, entry, platforms)
            done.extend(platforms)
            if len(done) >= 2:
                raise RuntimeError(step)

        return patch.object(ConfigEntries, "async_forward_entry_setups", forward)

    name = {
        "storage": "SentenceStorage",
        "websocket": "async_register_commands",
        "static": "async_register_static",
        "card": "async_register_card",
        "panel": "async_register_panel",
    }[step]
    if step in ("card", "panel"):
        import importlib

        original_step = getattr(importlib.import_module(f"{PACKAGE}.frontend"), name)

        async def after(hass):
            await original_step(hass)
            raise RuntimeError(step)

        return patch(f"{PACKAGE}.{name}", after)
    return patch(f"{PACKAGE}.{name}", side_effect=RuntimeError(step))


def _assert_nothing_left(hass: HomeAssistant, entry: MockConfigEntry) -> None:
    assert entry.state is ConfigEntryState.SETUP_ERROR
    assert "storage" not in hass.data.get(DOMAIN, {})
    assert "coordinator" not in hass.data.get(DOMAIN, {})
    assert entry.update_listeners == []
    assert _platforms(hass, entry) == []
    assert not [key for key in ir.async_get(hass).issues if key[0] == DOMAIN]


STEPS = ("storage", "websocket", "static", "card", "panel", "platforms")


@pytest.mark.parametrize("step", STEPS)
async def test_failed_setup_cleans_up_and_reload_works(hass, base, step):
    entry = _entry(hass)
    with _failure(step):
        assert not await hass.config_entries.async_setup(entry.entry_id)
        await hass.async_block_till_done()
    _assert_nothing_left(hass, entry)
    assert _card_urls(hass) == []
    assert PANEL_URL_PATH not in hass.data[frontend.DATA_PANELS]

    assert await hass.config_entries.async_reload(entry.entry_id)
    await hass.async_block_till_done()
    assert entry.state is ConfigEntryState.LOADED
    assert _platforms(hass, entry) == ["binary_sensor", "button", "sensor"]
    url, = _card_urls(hass)
    assert url.startswith(CARD_URL)
    assert PANEL_URL_PATH in hass.data[frontend.DATA_PANELS]


@pytest.mark.parametrize("step", ("card", "panel", "platforms"))
async def test_failed_setup_keeps_what_existed_before(hass, base, step, tmp_path):
    resources = hass.data["lovelace"].resources
    await resources.async_load()
    resources.loaded = True
    await resources.async_create_item({"res_type": "module", "url": f"{CARD_URL}?v=5.0.0"})
    frontend.async_register_built_in_panel(
        hass, "iframe", sidebar_title="Other", sidebar_icon="mdi:web",
        frontend_url_path=PANEL_URL_PATH, config={"url": "/x"},
    )
    sentences = tmp_path / "custom_sentences" / "en" / "ha_sentence_manager_HassTurnOn.yaml"
    sentences.parent.mkdir(parents=True)
    sentences.write_text("language: en\nintents:\n  HassTurnOn:\n    data:\n    - sentences: [qa on]\n")
    content = sentences.read_text()
    kept = [item["id"] for item in resources.async_items()]
    entry = _entry(hass)

    # A taken panel path means the panel step returns without registering.
    with _failure(step):
        assert not await hass.config_entries.async_setup(entry.entry_id)
        await hass.async_block_till_done()

    _assert_nothing_left(hass, entry)
    assert [item["id"] for item in resources.async_items()] == kept
    assert hass.data[frontend.DATA_PANELS][PANEL_URL_PATH].component_name == "iframe"
    assert sentences.read_text() == content


@pytest.mark.parametrize("already_there", (False, True))
async def test_failed_setup_removes_only_its_own_script_url(hass: HomeAssistant, tmp_path, already_there):
    """Without Lovelace resources the card is added as an extra frontend script."""
    hass.config.config_dir = str(tmp_path)
    for component in ("homeassistant", "http", "frontend"):
        assert await async_setup_component(hass, component, {})
    hass.data.pop("lovelace", None)
    manager = hass.data[frontend.DATA_EXTRA_MODULE_URL]

    def ours() -> set[str]:
        return {url for url in manager.urls if url.startswith(CARD_URL)}

    entry = _entry(hass)
    if already_there:
        assert await hass.config_entries.async_setup(entry.entry_id)
        assert await hass.config_entries.async_unload(entry.entry_id)
    before = ours()
    assert bool(before) is already_there

    hass.data.pop("lovelace", None)
    with _failure("panel"):
        assert not await hass.config_entries.async_setup(entry.entry_id)
        await hass.async_block_till_done()

    assert ours() == before


WS_STORAGE_COMMANDS = (
    {"type": "ha_sentence_manager/list"},
    {"type": "ha_sentence_manager/create", "language": "en", "intent": "HassTurnOn", "sentences": ["x"]},
    {"type": "ha_sentence_manager/update", "sentence_id": "en:HassTurnOn:v2_00000000",
     "patch": {"response": "x"}, "revision": "r"},
    {"type": "ha_sentence_manager/delete", "sentence_id": "en:HassTurnOn:v2_00000000", "revision": "r"},
)


async def test_websocket_commands_report_not_loaded_after_unload(
    hass, base, hass_ws_client, hass_read_only_access_token
):
    entry = _entry(hass)
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    admin = await hass_ws_client(hass)
    member = await hass_ws_client(hass, access_token=hass_read_only_access_token)
    assert await hass.config_entries.async_unload(entry.entry_id)

    for command in WS_STORAGE_COMMANDS:
        await admin.send_json_auto_id(dict(command))
        error = (await admin.receive_json())["error"]
        assert (error["code"], error.get("translation_key"), error.get("translation_domain")) == (
            "not_loaded", "not_loaded", DOMAIN
        ), command["type"]
        # Permissions come first, as before.
        await member.send_json_auto_id(dict(command))
        assert (await member.receive_json())["error"]["code"] == "unauthorized", command["type"]


async def test_failed_setup_releases_the_coordinator_subscriptions(hass, base):
    """Home Assistant 2025.2 skips async_on_unload after a setup exception."""
    original = ConfigEntries.async_forward_entry_setups
    seen = []

    async def forward(self, entry, platforms):
        await original(self, entry, platforms)
        if coordinator := hass.data[DOMAIN].get("coordinator"):
            seen.append(coordinator)
            raise RuntimeError("platforms")

    entry = _entry(hass)
    with patch.object(ConfigEntries, "async_forward_entry_setups", forward):
        assert not await hass.config_entries.async_setup(entry.entry_id)
        await hass.async_block_till_done()

    coordinator, = seen
    # Update listeners, dispatcher targets and the coordinator's own shutdown.
    assert (
        list(entry.update_listeners),
        list(hass.data.get(DATA_DISPATCHER, {}).get(SIGNAL_SENTENCES_CHANGED, {})),
        coordinator._shutdown_requested,
    ) == ([], [], True)
