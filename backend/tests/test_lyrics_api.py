from app.lyrics import routes
from app.lyrics.service import LyricsService
from tests.conftest import sign_in
from tests.test_lyrics_service import RomanizingSource

TRACK = {"track_id": "api-track", "title": "Song", "artist": "Artist", "duration_ms": 200000}


def test_jyutping_preference_round_trips(app_client):
    a = app_client()
    sign_in(a, "jp-pref@example.com")
    assert a.get("/api/preferences").json()["show_jyutping"] is False
    assert a.put("/api/preferences", json={"show_jyutping": True}).json()["show_jyutping"] is True


def test_marking_a_track_cantonese_is_shared(app_client, monkeypatch):
    monkeypatch.setattr(routes, "service", LyricsService([RomanizingSource("lrclib", romanized=False)]))
    a, b = app_client(), app_client()
    sign_in(a, "jp-a@example.com")
    sign_in(b, "jp-b@example.com")
    assert a.get("/api/lyrics", params=TRACK).json()["cantonese"] is False

    marked = a.put("/api/lyrics/cantonese", json={**TRACK, "cantonese": True}).json()
    assert marked["cantonese"] and marked["romanization_lines"][0]["text"].startswith("laan4")
    assert b.get("/api/lyrics", params=TRACK).json()["cantonese"] is True


def test_search_is_rate_limited_per_user(app_client, monkeypatch):
    monkeypatch.setattr(routes, "service", LyricsService([RomanizingSource("lrclib", romanized=False)]))
    a, b = app_client(), app_client()
    sign_in(a, "search-a@example.com")
    sign_in(b, "search-b@example.com")
    first = a.get("/api/lyrics/search", params={"q": "Song"})
    assert first.status_code == 200 and first.json()["results"][0]["song_id"] == "s1"
    assert a.get("/api/lyrics/search", params={"q": "Song"}).status_code == 429
    assert b.get("/api/lyrics/search", params={"q": "Song"}).status_code == 200  # per user


def test_song_ids_are_validated(app_client):
    a = app_client()
    sign_in(a, "song-id@example.com")
    assert a.get("/api/lyrics/song", params={"source": "lrclib", "song_id": "../x"}).status_code == 422


def test_two_camps_voting_leave_bystanders_with_the_guess(app_client, monkeypatch):
    monkeypatch.setattr(routes, "service", LyricsService([RomanizingSource("lrclib", romanized=False)]))
    a, b, c = app_client(), app_client(), app_client()
    for client, email in ((a, "camp-a@example.com"), (b, "camp-b@example.com"), (c, "bystander@example.com")):
        sign_in(client, email)
    track = {**TRACK, "track_id": "contested"}
    assert a.put("/api/lyrics/cantonese", json={**track, "cantonese": True}).json()["cantonese"] is True
    assert b.put("/api/lyrics/cantonese", json={**track, "cantonese": False}).json()["cantonese"] is False
    assert a.get("/api/lyrics", params=track).json()["cantonese"] is True  # each keeps their own
    assert c.get("/api/lyrics", params=track).json()["cantonese"] is False  # 1 : 1 → the guess


def test_untimed_lyrics_can_be_previewed_and_picked(app_client, monkeypatch):
    from tests.test_lyrics_service import PLAIN, FakeSource

    netease = FakeSource("netease", lrc=PLAIN)
    netease.hits = [netease.hits[0].__class__("123", "Song", ["Artist"], 200_000, source="netease")]
    monkeypatch.setattr(routes, "service", LyricsService([netease]))
    a, b = app_client(), app_client()
    sign_in(a, "plain-a@example.com")
    sign_in(b, "plain-b@example.com")
    assert a.get("/api/lyrics", params=TRACK).json()["lines"] == []  # automatic: none

    preview = a.get("/api/lyrics/song", params={"source": "netease", "song_id": "123"}).json()
    assert preview["synced"] is False and preview["lines"][0] == {"t": 0, "text": "First invented line"}
    [candidate] = a.get("/api/lyrics/candidates", params=TRACK).json()["candidates"]
    assert candidate["synced"] is False  # known since the preview

    picked = a.post("/api/lyrics/choice", json={**TRACK, "source": "netease", "song_id": "123"})
    assert picked.status_code == 200 and picked.json()["synced"] is False and picked.json()["manual"] is True
    shown = b.get("/api/lyrics", params=TRACK).json()
    assert shown["synced"] is False and shown["song_id"] == "123"


def test_a_song_with_no_lyrics_at_all_is_422(app_client, monkeypatch):
    from tests.test_lyrics_service import FakeSource

    monkeypatch.setattr(routes, "service", LyricsService([FakeSource("netease", lrc=None)]))
    a = app_client()
    sign_in(a, "nolyrics@example.com")
    assert a.get("/api/lyrics/song", params={"source": "netease", "song_id": "9"}).status_code == 422
    assert a.post("/api/lyrics/choice", json={**TRACK, "source": "netease", "song_id": "9"}).status_code == 422


def test_track_offset_comes_with_the_lyrics_per_reader(app_client, monkeypatch):
    monkeypatch.setattr(routes, "service", LyricsService([RomanizingSource("lrclib", romanized=False)]))
    a, b = app_client(), app_client()
    sign_in(a, "offset-a@example.com")
    sign_in(b, "offset-b@example.com")
    track = {**TRACK, "track_id": "feed:abc"}
    assert a.get("/api/lyrics", params=track).json()["track_offset_ms"] == 0

    saved = a.put("/api/preferences/track-offset", json={"track_id": "feed:abc", "offset_ms": 1250})
    assert saved.status_code == 200 and saved.json() == {"track_id": "feed:abc", "offset_ms": 1250}
    assert a.get("/api/lyrics", params=track).json()["track_offset_ms"] == 1250
    assert a.get("/api/lyrics", params={**track, "track_id": "other"}).json()["track_offset_ms"] == 0
    assert b.get("/api/lyrics", params=track).json()["track_offset_ms"] == 0  # per reader
    # Also on the answers that replace the shown lyrics.
    assert a.put("/api/lyrics/cantonese", json={**track, "cantonese": True}).json()["track_offset_ms"] == 1250
    assert a.get("/api/preferences").json()["sync_offset_ms"] == 0  # the global is separate

    a.put("/api/preferences/track-offset", json={"track_id": "feed:abc", "offset_ms": -800})
    assert a.get("/api/lyrics", params=track).json()["track_offset_ms"] == -800
    a.put("/api/preferences/track-offset", json={"track_id": "feed:abc", "offset_ms": 0})  # clear
    assert a.get("/api/lyrics", params=track).json()["track_offset_ms"] == 0


def test_track_offset_is_validated(app_client):
    a = app_client()
    sign_in(a, "offset-bad@example.com")
    put = lambda body: a.put("/api/preferences/track-offset", json=body).status_code  # noqa: E731
    assert put({"track_id": "t", "offset_ms": 30_000}) == 200
    assert put({"track_id": "t", "offset_ms": 30_001}) == 422
    assert put({"track_id": "t", "offset_ms": -30_001}) == 422
    assert put({"track_id": "", "offset_ms": 100}) == 422
    assert put({"track_id": "x" * 161, "offset_ms": 100}) == 422
    assert app_client().put("/api/preferences/track-offset", json={"track_id": "t", "offset_ms": 1}).status_code == 401


def test_a_manual_pick_clears_the_pickers_own_track_offset(app_client, monkeypatch):
    from tests.test_lyrics_service import FakeSource

    monkeypatch.setattr(routes, "service", LyricsService([FakeSource("netease"), FakeSource("lrclib")]))
    a, b = app_client(), app_client()
    sign_in(a, "pick-offset-a@example.com")
    sign_in(b, "pick-offset-b@example.com")
    for client, ms in ((a, 2_400), (b, -900)):
        client.put("/api/preferences/track-offset", json={"track_id": TRACK["track_id"], "offset_ms": ms})
        client.put("/api/preferences/track-offset", json={"track_id": "elsewhere", "offset_ms": ms})
    [candidate, *_] = a.get("/api/lyrics/candidates", params=TRACK).json()["candidates"]

    picked = a.post("/api/lyrics/choice", json={**TRACK, "source": candidate["source"], "song_id": candidate["song_id"]})
    assert picked.status_code == 200 and picked.json()["track_offset_ms"] == 0
    assert a.get("/api/lyrics", params=TRACK).json()["track_offset_ms"] == 0
    assert a.get("/api/lyrics", params={**TRACK, "track_id": "elsewhere"}).json()["track_offset_ms"] == 2_400  # other tracks kept
    assert b.get("/api/lyrics", params=TRACK).json()["track_offset_ms"] == -900  # other readers kept

    # A failed pick changes nothing.
    a.put("/api/preferences/track-offset", json={"track_id": TRACK["track_id"], "offset_ms": 500})
    assert a.post("/api/lyrics/choice", json={**TRACK, "source": "nowhere", "song_id": "1"}).status_code == 400
    assert a.get("/api/lyrics", params=TRACK).json()["track_offset_ms"] == 500
