from dataclasses import dataclass
from typing import Protocol

from app.core.nowplaying import NowPlaying


@dataclass
class SpotifyCredentials:
    """One user's own Spotify Developer app."""

    client_id: str
    client_secret: str


@dataclass
class TokenBundle:
    access_token: str
    refresh_token: str
    expires_in: float  # seconds


class SpotifyAuthError(Exception):
    """Spotify rejected the app credentials or the refresh token (revoked access,
    secret rotated, app deleted). Retrying won't help — the user has to reconnect."""


class SpotifyRateLimited(Exception):
    """Spotify answered 429. retry_after: its Retry-After header in seconds (None if absent)."""

    def __init__(self, retry_after: float | None) -> None:
        super().__init__(f"rate limited, retry after {retry_after}")
        self.retry_after = retry_after


@dataclass
class QueuedTrack:
    """A track waiting in the user's playback queue — the same fields currently-playing
    gives for it, so a lyrics lookup for it hits the same cache rows later."""

    track_id: str
    name: str
    artist: str
    duration_ms: int | None


class SpotifyClientPort(Protocol):
    """Everything the service layer needs from Spotify's OAuth + Web API."""

    def build_authorize_url(self, creds: SpotifyCredentials, state: str, redirect_uri: str) -> str: ...

    async def exchange_code(self, creds: SpotifyCredentials, code: str, redirect_uri: str) -> TokenBundle: ...

    async def refresh(self, creds: SpotifyCredentials, refresh_token: str) -> TokenBundle: ...

    async def get_currently_playing(self, access_token: str) -> NowPlaying | None:
        """Raises SpotifyAuthError when the access token is no longer accepted."""
        ...

    async def get_queue(self, access_token: str) -> list[QueuedTrack]:
        """What plays after the current item, in order (tracks only: episodes and
        local files are left out). Needs only `user-read-playback-state`.
        Raises SpotifyRateLimited on 429, SpotifyAuthError on 401."""
        ...
