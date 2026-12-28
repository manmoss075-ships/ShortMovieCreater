from fastapi import APIRouter, HTTPException, Response, UploadFile

from app.schemas.beat import Beat, BeatInput, BeatSummary
from app.services.beat import create_beat, delete_beat, get_beat, list_beats, update_beat, wav_to_mp3

router = APIRouter(prefix="/api/beats", tags=["beats"])


@router.get("")
def get_beats() -> list[BeatSummary]:
    return list_beats()


@router.post("", status_code=201)
def post_beat(content: BeatInput) -> Beat:
    return create_beat(content)


@router.post("/mp3", response_class=Response, responses={200: {"content": {"audio/mpeg": {}}}})
def post_mp3(file: UploadFile) -> Response:
    return Response(content=wav_to_mp3(file.file.read()), media_type="audio/mpeg")


@router.get("/{beat_id}")
def read_beat(beat_id: str) -> Beat:
    beat = get_beat(beat_id)
    if beat is None:
        raise HTTPException(status_code=404, detail="ビートが見つかりません")
    return beat


@router.put("/{beat_id}")
def put_beat(beat_id: str, content: BeatInput) -> Beat:
    beat = update_beat(beat_id, content)
    if beat is None:
        raise HTTPException(status_code=404, detail="ビートが見つかりません")
    return beat


@router.delete("/{beat_id}", status_code=204)
def remove_beat(beat_id: str) -> Response:
    if not delete_beat(beat_id):
        raise HTTPException(status_code=404, detail="ビートが見つかりません")
    return Response(status_code=204)
