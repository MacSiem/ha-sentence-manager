"""Config flow for the HA Sentence Manager integration."""

from __future__ import annotations

from typing import Any

import voluptuous as vol

from homeassistant import config_entries
from homeassistant.core import callback
from homeassistant.helpers.selector import (
    BooleanSelector,
    SelectSelector,
    SelectSelectorConfig,
    SelectSelectorMode,
)

from .const import DOMAIN
from .websocket_api import (
    CONF_ALLOW_HOUSEHOLD_READ as CONF_ALLOW_HOUSEHOLD_READ,
    CONF_HOUSEHOLD_READ_USERS as CONF_HOUSEHOLD_READ_USERS,
    all_household_can_read as all_household_can_read,
)


class HASentenceManagerConfigFlow(config_entries.ConfigFlow, domain=DOMAIN):
    """Handle a config flow for HA Sentence Manager."""

    VERSION = 1

    async def async_step_user(
        self, user_input: dict[str, Any] | None = None
    ) -> config_entries.ConfigFlowResult:
        """Handle the initial setup step."""
        await self.async_set_unique_id(DOMAIN)
        self._abort_if_unique_id_configured()

        if user_input is not None:
            return self.async_create_entry(title="HA Sentence Manager", data={})

        return self.async_show_form(step_id="user", data_schema=None)

    @staticmethod
    @callback
    def async_get_options_flow(
        config_entry: config_entries.ConfigEntry,
    ) -> HASentenceManagerOptionsFlow:
        """Open the native integration options."""
        return HASentenceManagerOptionsFlow()


class HASentenceManagerOptionsFlow(config_entries.OptionsFlow):
    """Configure sentence read access for household accounts."""

    async def async_step_init(
        self, user_input: dict[str, Any] | None = None
    ) -> config_entries.ConfigFlowResult:
        """Show or save the household read policy."""
        if user_input is not None:
            return self.async_create_entry(
                title="", data={**self.config_entry.options, **user_input}
            )

        users = sorted(
            (
                user
                for user in await self.hass.auth.async_get_users()
                if user.is_active and not user.system_generated and not user.is_admin
            ),
            key=lambda user: ((user.name or "").casefold(), user.id),
        )
        user_ids = {user.id for user in users}
        options = self.config_entry.options
        selected_ids = [
            user_id
            for user_id in options.get(CONF_HOUSEHOLD_READ_USERS, [])
            if user_id in user_ids
        ]
        schema = vol.Schema(
            {
                vol.Required(
                    CONF_ALLOW_HOUSEHOLD_READ,
                    default=all_household_can_read(self.config_entry),
                ): BooleanSelector(),
                vol.Optional(
                    CONF_HOUSEHOLD_READ_USERS, default=list
                ): SelectSelector(
                    SelectSelectorConfig(
                        options=[
                            {"value": user.id, "label": user.name or user.id}
                            for user in users
                        ],
                        multiple=True,
                        mode=SelectSelectorMode.DROPDOWN,
                    )
                ),
            }
        )
        return self.async_show_form(
            step_id="init",
            data_schema=self.add_suggested_values_to_schema(
                schema, {CONF_HOUSEHOLD_READ_USERS: selected_ids}
            ),
        )
