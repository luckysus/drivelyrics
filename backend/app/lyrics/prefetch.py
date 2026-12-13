"""Warming the shared lyrics cache for a track before anyone opens it: the lookup the
reader's own screen would make (their source order, pins and all), so the TrackMatch
and LyricsText rows it will hit exist when the track starts. Called for the track
coming up next in a watched Spotify session (spotify/poller.py)."""

import logging

from sqlmodel import Session

from app.core.db import engine
from app.lyrics.order import reader_order
from app.lyrics.service import LyricsService, TrackInfo
from app.preferences.service import get_preferences

log = logging.getLogger(__name__)


async def warm(service: LyricsService, user_id: int, tracks: list[TrackInfo]) -> None:
    for track in tracks:
        with Session(engine) as db:
            prefs = get_preferences(db, user_id)
            order = reader_order(db, user_id, track, prefs.lyrics_source, prefs.show_translation)
            # Per-track lock inside: if the screen asks for it meanwhile, it waits for
            # this lookup instead of starting its own. Already-cached tracks cost no
            # provider request.
            await service.get_lyrics(db, track, order, user_id, prefetch=True)
