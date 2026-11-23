"""Validation helpers for user-submitted feedback and image attachments."""

import os
import re
from typing import Optional

MAX_FEEDBACK_LENGTH = 5000
MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024
MAX_ATTACHMENTS = 3
FEEDBACK_CATEGORIES = {"bug", "feature_request", "enhancement", "general"}
FEEDBACK_PLATFORMS = {"web", "ios", "android", "windows", "macos", "other"}
_IMAGE_SIGNATURES = {
    "image/png": lambda data: data.startswith(b"\x89PNG\r\n\x1a\n"),
    "image/jpeg": lambda data: data.startswith(b"\xff\xd8\xff"),
    "image/webp": lambda data: len(data) >= 12 and data[:4] == b"RIFF" and data[8:12] == b"WEBP",
    "application/pdf": lambda data: data.startswith(b"%PDF-"),
}
_EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


def normalize_feedback(
    category: str,
    platform: str,
    description: str,
    rating: Optional[str] = None,
    contact_email: Optional[str] = None,
) -> dict:
    category = str(category or "").strip().lower()
    platform = str(platform or "").strip().lower()
    description = str(description or "").strip()
    email = str(contact_email or "").strip()
    if category not in FEEDBACK_CATEGORIES:
        raise ValueError("Choose a valid feedback category.")
    if platform not in FEEDBACK_PLATFORMS:
        raise ValueError("Choose a valid platform.")
    if not description:
        raise ValueError("Describe the issue or feedback before submitting.")
    if len(description) > MAX_FEEDBACK_LENGTH:
        raise ValueError(f"Feedback must be {MAX_FEEDBACK_LENGTH} characters or fewer.")
    if email and (len(email) > 254 or not _EMAIL_RE.fullmatch(email)):
        raise ValueError("Enter a valid contact email address.")
    normalized_rating = None
    if rating not in (None, ""):
        try:
            normalized_rating = int(rating)
        except (TypeError, ValueError) as exc:
            raise ValueError("Rating must be between 1 and 5.") from exc
        if normalized_rating < 1 or normalized_rating > 5:
            raise ValueError("Rating must be between 1 and 5.")
    return {
        "category": category,
        "platform": platform,
        "description": description,
        "rating": normalized_rating,
        "contact_email": email or None,
    }


def validate_attachment(filename: str, data: bytes) -> dict:
    if not data:
        raise ValueError("Attachments cannot be empty.")
    if len(data) > MAX_ATTACHMENT_BYTES:
        raise ValueError("Each attachment must be 10 MB or smaller.")
    content_type = next(
        (mime for mime, matches in _IMAGE_SIGNATURES.items() if matches(data)),
        None,
    )
    if not content_type:
        raise ValueError("Attach a PNG, JPEG, WebP image, or PDF file.")
    safe_name = os.path.basename(str(filename or "attachment").replace("\\", "/"))
    safe_name = safe_name.replace('"', "").replace("\r", "").replace("\n", "").strip()
    return {
        "filename": (safe_name or "attachment")[:120],
        "content_type": content_type,
        "size": len(data),
    }
