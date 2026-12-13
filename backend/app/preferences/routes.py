from fastapi import APIRouter, Depends
from sqlmodel import Session

from app.auth.deps import current_user
from app.auth.models import User
from app.core.db import get_session
from app.preferences.schemas import PreferencesResponse, PreferencesUpdate, TrackOffsetResponse, TrackOffsetUpdate
from app.preferences.service import get_preferences, set_track_offset, update_preferences

router = APIRouter(prefix="/api/preferences", tags=["preferences"])


@router.get("", response_model=PreferencesResponse)
def read_preferences(user: User = Depends(current_user), session: Session = Depends(get_session)):
    return PreferencesResponse.model_validate(get_preferences(session, user.id), from_attributes=True)


@router.put("", response_model=PreferencesResponse)
def write_preferences(patch: PreferencesUpdate, user: User = Depends(current_user), session: Session = Depends(get_session)):
    return PreferencesResponse.model_validate(update_preferences(session, user.id, patch), from_attributes=True)


@router.put("/track-offset", response_model=TrackOffsetResponse)
def write_track_offset(body: TrackOffsetUpdate, user: User = Depends(current_user), session: Session = Depends(get_session)):
    """The reader's own lyrics timing for one track (0 clears it). It is read back with
    that track's lyrics (`LyricsResponse.track_offset_ms`), so a track change costs no
    extra request."""
    return TrackOffsetResponse(track_id=body.track_id, offset_ms=set_track_offset(session, user.id, body.track_id, body.offset_ms))
