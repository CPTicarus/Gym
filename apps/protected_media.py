import mimetypes
import re
from pathlib import PurePosixPath

from django.http import FileResponse, Http404, HttpResponse, StreamingHttpResponse
from django.utils.http import content_disposition_header


_BYTE_RANGE = re.compile(r"bytes=([0-9]{0,20})-([0-9]{0,20})", re.IGNORECASE)


def _byte_range(header, size):
    match = _BYTE_RANGE.fullmatch(header)
    if not match or size == 0:
        return None

    first, last = match.groups()
    if not first:
        suffix_length = int(last or 0)
        return (max(size - suffix_length, 0), size - 1) if suffix_length else None

    start = int(first)
    end = min(int(last), size - 1) if last else size - 1
    return (start, end) if start <= end else None


class _FileSlice:
    def __init__(self, file, start, length):
        self.file = file
        self.start = start
        self.length = length

    def __iter__(self):
        self.file.seek(self.start)
        remaining = self.length
        while remaining:
            chunk = self.file.read(min(remaining, 64 * 1024))
            if not chunk:
                break
            yield chunk
            remaining -= len(chunk)

    def close(self):
        self.file.close()


def protected_media_response(request, media):
    """Serve an authorized stored upload, including a single video byte range."""
    if not media:
        raise Http404

    try:
        file = media.storage.open(media.name, "rb")
    except FileNotFoundError as exc:
        raise Http404 from exc

    filename = PurePosixPath(media.name).name
    content_type = mimetypes.guess_type(filename)[0] or ""
    if not content_type.startswith(("image/", "video/")):
        content_type = "application/octet-stream"

    headers = {
        "Accept-Ranges": "bytes",
        "Cache-Control": "private, no-store",
        "Content-Disposition": content_disposition_header(False, filename),
        "Content-Security-Policy": "default-src 'none'; sandbox",
        "X-Content-Type-Options": "nosniff",
    }
    # Without a validator, an If-Range request must get the complete file.
    range_header = request.headers.get("Range") if not request.headers.get("If-Range") else None
    if request.method == "HEAD":
        headers["Content-Length"] = file.size
        file.close()
        return HttpResponse(content_type=content_type, headers=headers)

    if not range_header:
        return FileResponse(file, content_type=content_type, headers=headers)

    size = file.size
    bounds = _byte_range(range_header, size)
    if bounds is None:
        file.close()
        headers["Content-Range"] = f"bytes */{size}"
        return HttpResponse(status=416, headers=headers)

    start, end = bounds
    length = end - start + 1
    headers["Content-Length"] = length
    headers["Content-Range"] = f"bytes {start}-{end}/{size}"
    return StreamingHttpResponse(
        _FileSlice(file, start, length), status=206, content_type=content_type, headers=headers,
    )
