import logging
import uuid
from pathlib import Path

from fastapi import APIRouter, HTTPException, Request, Response
from fastapi.responses import FileResponse

log = logging.getLogger("dailyrep")

MAX_BYTES = 2 * 1024 * 1024


def photo_path(photos_dir: Path, exercise_id: str) -> Path:
    # Parsing as a UUID guarantees the name can't contain path separators or "..".
    try:
        clean = str(uuid.UUID(exercise_id))
    except ValueError as err:
        raise HTTPException(status_code=422, detail="Exercise id must be a UUID") from err
    return photos_dir / f"{clean}.jpg"


def delete_photo(photos_dir: Path, exercise_id: str) -> None:
    try:
        path = photos_dir / f"{uuid.UUID(exercise_id)}.jpg"
    except ValueError:
        return  # a non-UUID id can't have a stored photo
    if path.exists():
        path.unlink()
        log.debug("deleted photo %s", path.name)


def make_router(photos_dir: Path) -> APIRouter:
    router = APIRouter()

    @router.put("/api/exercises/{exercise_id}/photo", status_code=204)
    async def put_photo(exercise_id: str, request: Request) -> Response:
        path = photo_path(photos_dir, exercise_id)
        if request.headers.get("content-type", "").split(";")[0].strip() != "image/jpeg":
            raise HTTPException(status_code=415, detail="Photo must be image/jpeg")
        body = await request.body()
        if len(body) > MAX_BYTES:
            raise HTTPException(status_code=413, detail="Photo is larger than 2 MB")
        photos_dir.mkdir(parents=True, exist_ok=True)
        # Write then rename, so a crash mid-write never leaves a half photo under the real name.
        tmp = path.with_suffix(".tmp")
        tmp.write_bytes(body)
        tmp.replace(path)
        log.debug("stored photo %s (%d bytes)", path.name, len(body))
        return Response(status_code=204)

    @router.get("/api/exercises/{exercise_id}/photo")
    def get_photo(exercise_id: str) -> FileResponse:
        path = photo_path(photos_dir, exercise_id)
        if not path.exists():
            raise HTTPException(status_code=404, detail="No photo")
        return FileResponse(path, media_type="image/jpeg")

    return router
