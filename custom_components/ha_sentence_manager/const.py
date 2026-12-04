"""Constants for the HA Sentence Manager integration."""

DOMAIN = "ha_sentence_manager"
VERSION = "5.3.0"
CARD_FILENAME = "ha-sentence-manager.js"
CARD_URL = f"/{DOMAIN}/{CARD_FILENAME}"
STATIC_URL_BASE = f"/{DOMAIN}"
CARD_ELEMENT = "ha-sentence-manager"
PANEL_URL_PATH = "ha-sentence-manager"
PANEL_TITLE = "Sentence Manager"
PANEL_ICON = "mdi:text-box-edit-outline"
STORAGE_VERSION = 1
CUSTOM_SENTENCES_DIR_NAME = "custom_sentences"
FILE_PREFIX = "ha_sentence_manager_"

# Fired after every saved create/update/delete (card, services or WebSocket).
EVENT_SENTENCES_CHANGED = f"{DOMAIN}_changed"
# Internal dispatcher signal that refreshes the integration's own entities.
SIGNAL_SENTENCES_CHANGED = f"{DOMAIN}_sentences_changed"

SERVICE_RELOAD = "reload"
SERVICE_CREATE = "create_sentence"
SERVICE_UPDATE = "update_sentence"
SERVICE_DELETE = "delete_sentence"
SERVICE_LIST = "list_sentences"
