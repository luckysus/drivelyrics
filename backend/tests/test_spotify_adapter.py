"""Spotify's queue endpoint against a fake transport: what the look-ahead keeps."""

import httpx
import pytest

from app.spotify import adapter
from app.spotify.ports import QueuedTrack, SpotifyAuthError, SpotifyRateLimited

QUEUE = {
    "currently_playing": {"type": "track", "id": "now", "name": "Now", "artists": [{"name": "A"}], "duration_ms": 1},
    "queue": [
        {"type": "track", "id": "t1", "name": "後來的我們", "artists": [{"name": "五月天"}, {"name": "B"}], "duration_ms": 245_000},
        {"type": "episode", "id": "e1", "name": "A podcast", "duration_ms": 3_600_000},
        {"type": "track", "id": None, "name": "A local file", "artists": [], "duration_ms": 1},
        {"type": "track", "id": "t2", "name": "Two", "artists": [{"name": "C"}], "duration_ms": 180_000},
    ],
}


def _client(monkeypatch, response: httpx.Response, seen: list | None = None):
    def handler(request: httpx.Request) -> httpx.Response:
        if seen is not None:
            seen.append(request)
        return response

    real = httpx.AsyncClient
    monkeypatch.setattr(adapter.httpx, "AsyncClient", lambda **kw: real(transport=httpx.MockTransport(handler), **kw))
    return adapter.SpotifyApiClient()


async def test_queue_keeps_tracks_in_order_with_original_script_names(monkeypatch):
    seen: list[httpx.Request] = []
    client = _client(monkeypatch, httpx.Response(200, json=QUEUE), seen)
    assert await client.get_queue("tok") == [
        QueuedTrack("t1", "後來的我們", "五月天, B", 245_000),
        QueuedTrack("t2", "Two", "C", 180_000),
    ]
    assert seen[0].url.path == "/v1/me/player/queue"
    assert seen[0].headers["Accept-Language"] == "zh-CN" and seen[0].headers["Authorization"] == "Bearer tok"


async def test_queue_429_carries_retry_after(monkeypatch):
    client = _client(monkeypatch, httpx.Response(429, headers={"Retry-After": "17"}))
    with pytest.raises(SpotifyRateLimited) as exc:
        await client.get_queue("tok")
    assert exc.value.retry_after == 17


async def test_queue_401(monkeypatch):
    with pytest.raises(SpotifyAuthError):
        await _client(monkeypatch, httpx.Response(401)).get_queue("tok")


async def test_queue_empty(monkeypatch):
    assert await _client(monkeypatch, httpx.Response(200, json={"currently_playing": None, "queue": []})).get_queue("tok") == []


def test_scopes_unchanged():
    # Owner, 2026-12-13: the look-ahead must not ask users for more permissions.
    assert adapter.SCOPES == "user-read-currently-playing user-read-playback-state"
