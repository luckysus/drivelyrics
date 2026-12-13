from typing import Literal

from pydantic import BaseModel, Field

SYNC_LIMIT_MS = 3_000  # the global offset (device latency)
TRACK_SYNC_LIMIT_MS = 30_000  # per song: a lyrics file can be off by a long intro

LyricsSource = Literal["auto", "netease", "lrclib"]


class PreferencesResponse(BaseModel):
    show_translation: bool
    show_album_art: bool
    keep_screen_awake: bool
    lyrics_source: LyricsSource
    show_jyutping: bool
    sync_offset_ms: int


class PreferencesUpdate(BaseModel):
    """All fields optional — PATCH-style partial update. `None` means "leave as is",
    which is why these can't just reuse PreferencesResponse's non-optional fields."""

    show_translation: bool | None = None
    show_album_art: bool | None = None
    keep_screen_awake: bool | None = None
    lyrics_source: LyricsSource | None = None
    show_jyutping: bool | None = None
    sync_offset_ms: int | None = Field(default=None, ge=-SYNC_LIMIT_MS, le=SYNC_LIMIT_MS)


class TrackOffsetUpdate(BaseModel):
    """One track's own lyrics timing, ms, positive = earlier; added to sync_offset_ms.
    0 clears it."""

    track_id: str = Field(min_length=1, max_length=160)
    offset_ms: int = Field(ge=-TRACK_SYNC_LIMIT_MS, le=TRACK_SYNC_LIMIT_MS)


class TrackOffsetResponse(BaseModel):
    track_id: str
    offset_ms: int
