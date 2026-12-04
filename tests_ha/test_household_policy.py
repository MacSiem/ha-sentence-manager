"""Exercise the household policy through native HA options and WebSocket APIs."""

import asyncio
from http import HTTPStatus
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest
from homeassistant import loader
from homeassistant.config_entries import ConfigEntryState
from homeassistant.core import HomeAssistant
from homeassistant.setup import async_setup_component
from pytest_homeassistant_custom_component.common import MockConfigEntry

from custom_components.ha_sentence_manager.config_flow import (
    CONF_ALLOW_HOUSEHOLD_READ,
    CONF_HOUSEHOLD_READ_USERS,
)
from custom_components.ha_sentence_manager.const import DOMAIN
from custom_components.ha_sentence_manager.websocket_api import async_register_commands

_OPTIONS_PATH = "/api/config/config_entries/options/flow"
_LIST = {"type": f"{DOMAIN}/list", "language": "en"}
_SENTENCES = [{"sentences": ["Turn on the hallway light"]}]


@pytest.fixture
def entry(hass: HomeAssistant) -> MockConfigEntry:
    config_entry = MockConfigEntry(domain=DOMAIN, state=ConfigEntryState.LOADED)
    config_entry.add_to_hass(hass)
    return config_entry


async def test_only_admin_can_configure_household_read(
    hass: HomeAssistant, entry, hass_client, hass_read_only_user, hass_read_only_access_token
) -> None:
    assert await async_setup_component(hass, "config", {})
    integration = await loader.async_get_integration(hass, DOMAIN)
    await integration.async_get_platform("config_flow")
    admin = await hass_client()
    household = await hass_client(hass_read_only_access_token)

    response = await household.post(_OPTIONS_PATH, json={"handler": entry.entry_id})
    assert response.status == HTTPStatus.UNAUTHORIZED

    response = await admin.post(_OPTIONS_PATH, json={"handler": entry.entry_id})
    assert response.status == HTTPStatus.OK
    form = await response.json()
    schema = {field["name"]: field for field in form["data_schema"]}
    assert schema[CONF_ALLOW_HOUSEHOLD_READ]["default"] is True
    assert schema[CONF_HOUSEHOLD_READ_USERS]["selector"]["select"]["options"] == [
        {"value": hass_read_only_user.id, "label": hass_read_only_user.name}
    ]

    path = f"{_OPTIONS_PATH}/{form['flow_id']}"
    policy = {
        CONF_ALLOW_HOUSEHOLD_READ: False,
        CONF_HOUSEHOLD_READ_USERS: [hass_read_only_user.id],
    }
    response = await household.post(path, json=policy)
    assert response.status == HTTPStatus.UNAUTHORIZED
    assert dict(entry.options) == {}

    response = await admin.post(path, json=policy)
    assert response.status == HTTPStatus.OK
    assert dict(entry.options) == policy

    response = await admin.post(_OPTIONS_PATH, json={"handler": entry.entry_id})
    assert response.status == HTTPStatus.OK
    form = await response.json()
    schema = {field["name"]: field for field in form["data_schema"]}
    assert schema[CONF_HOUSEHOLD_READ_USERS]["description"]["suggested_value"] == [
        hass_read_only_user.id
    ]
    response = await admin.post(
        f"{_OPTIONS_PATH}/{form['flow_id']}", json={CONF_ALLOW_HOUSEHOLD_READ: False}
    )
    assert response.status == HTTPStatus.OK
    assert entry.options[CONF_HOUSEHOLD_READ_USERS] == []


async def test_list_defaults_to_open_then_follows_live_policy(
    hass: HomeAssistant, entry, hass_ws_client, hass_read_only_user, hass_read_only_access_token
) -> None:
    household = await hass_ws_client(access_token=hass_read_only_access_token)
    admin = await hass_ws_client()
    async_register_commands(hass)
    list_all = AsyncMock(return_value=_SENTENCES)
    hass.data[DOMAIN] = {"storage": SimpleNamespace(list_all=list_all)}

    await household.send_json_auto_id(dict(_LIST))
    assert (await household.receive_json())["result"] == _SENTENCES
    list_all.assert_awaited_once_with("en")
    list_all.reset_mock()

    hass.config_entries.async_update_entry(entry, options={CONF_ALLOW_HOUSEHOLD_READ: False})
    await household.send_json_auto_id(dict(_LIST))
    assert (await household.receive_json())["error"]["code"] == "unauthorized"
    list_all.assert_not_awaited()
    await admin.send_json_auto_id(dict(_LIST))
    assert (await admin.receive_json())["result"] == _SENTENCES

    hass.config_entries.async_update_entry(
        entry,
        options={
            CONF_ALLOW_HOUSEHOLD_READ: False,
            CONF_HOUSEHOLD_READ_USERS: [hass_read_only_user.id],
        },
    )
    await household.send_json_auto_id(dict(_LIST))
    assert (await household.receive_json())["result"] == _SENTENCES

    for command, args in (
        ("create", {"intent": "Example", "sentences": ["Example"], "language": "en"}),
        ("update", {"sentence_id": "id", "patch": {}, "revision": "rev"}),
        ("delete", {"sentence_id": "id", "revision": "rev"}),
        ("reload", {}),
    ):
        await household.send_json_auto_id({"type": f"{DOMAIN}/{command}", **args})
        assert (await household.receive_json())["error"]["code"] == "unauthorized"


@pytest.mark.parametrize("storage_fails", [False, True])
async def test_revocation_during_read_replaces_storage_response(
    hass: HomeAssistant, entry, hass_ws_client, hass_read_only_access_token, storage_fails
) -> None:
    household = await hass_ws_client(access_token=hass_read_only_access_token)
    async_register_commands(hass)
    started = asyncio.Event()
    release = asyncio.Event()

    async def list_all(language: str) -> list:
        started.set()
        await release.wait()
        if storage_fails:
            raise OSError("private file name")
        return _SENTENCES

    hass.data[DOMAIN] = {"storage": SimpleNamespace(list_all=list_all)}
    await household.send_json_auto_id(dict(_LIST))
    try:
        await asyncio.wait_for(started.wait(), timeout=5)
        hass.config_entries.async_update_entry(entry, options={CONF_ALLOW_HOUSEHOLD_READ: False})
    finally:
        release.set()

    assert await household.receive_json() == {
        "id": 1,
        "type": "result",
        "success": False,
        "error": {"code": "unauthorized", "message": "Unauthorized"},
    }
