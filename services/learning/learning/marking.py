"""Ask the marker service to mark one submission."""

import httpx


class MarkerDown(Exception):
    """The marker did not answer. The submission stays pending."""


class BadContent(Exception):
    """The content does not fit this kind of question."""


class HttpMarker:
    def __init__(self, url: str, timeout_s: float = 4.0):
        self._client = httpx.Client(base_url=url, timeout=timeout_s)

    def __call__(self, activity: dict, content: dict) -> dict:
        try:
            reply = self._client.post("/mark", json={"activity": activity, "content": content})
        except httpx.HTTPError as error:
            raise MarkerDown from error
        if reply.status_code == 422:
            raise BadContent
        if reply.status_code != 200:
            raise MarkerDown
        return reply.json()
