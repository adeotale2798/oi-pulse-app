import pytest

import feedback_service


def test_normalize_feedback_trims_text_and_parses_optional_rating():
    result = feedback_service.normalize_feedback(
        " BUG ",
        "Web",
        "  A reproducible issue  ",
        "4",
        "person@example.test",
    )

    assert result == {
        "category": "bug",
        "platform": "web",
        "description": "A reproducible issue",
        "rating": 4,
        "contact_email": "person@example.test",
    }


def test_normalize_feedback_defaults_optional_fields():
    result = feedback_service.normalize_feedback(
        "general",
        "other",
        "A general note",
    )

    assert result["rating"] is None
    assert result["contact_email"] is None


@pytest.mark.parametrize(
    ("kwargs", "message"),
    [
        ({"category": "unknown", "platform": "web", "description": "Issue"}, "category"),
        ({"category": "bug", "platform": "unknown", "description": "Issue"}, "platform"),
        ({"category": "bug", "platform": "web", "description": " "}, "Describe"),
        ({"category": "bug", "platform": "web", "description": "x" * 5001}, "5000"),
        ({"category": "bug", "platform": "web", "description": "Issue", "rating": "not a number"}, "Rating"),
        ({"category": "bug", "platform": "web", "description": "Issue", "rating": "6"}, "Rating"),
        ({"category": "bug", "platform": "web", "description": "Issue", "contact_email": "invalid"}, "email"),
        ({"category": "bug", "platform": "web", "description": "Issue", "contact_email": f"{'a' * 244}@example.com"}, "email"),
    ],
)
def test_normalize_feedback_rejects_invalid_values(kwargs, message):
    with pytest.raises(ValueError, match=message):
        feedback_service.normalize_feedback(**kwargs)


def test_validate_attachment_checks_content_signature_and_sanitizes_filename():
    metadata = feedback_service.validate_attachment(
        '../../issue.png',
        b"\x89PNG\r\n\x1a\n" + b"image-content",
    )

    assert metadata == {
        "filename": "issue.png",
        "content_type": "image/png",
        "size": len(b"\x89PNG\r\n\x1a\nimage-content"),
    }


def test_validate_attachment_rejects_unsupported_and_oversized_content():
    with pytest.raises(ValueError, match="cannot be empty"):
        feedback_service.validate_attachment("empty.png", b"")
    with pytest.raises(ValueError, match="PNG, JPEG"):
        feedback_service.validate_attachment("report.txt", b"plain text")
    with pytest.raises(ValueError, match="10 MB"):
        feedback_service.validate_attachment(
            "large.pdf",
            b"%PDF-" + b"x" * feedback_service.MAX_ATTACHMENT_BYTES,
        )


@pytest.mark.parametrize(
    ("filename", "content", "content_type"),
    [
        ("photo.jpg", b"\xff\xd8\xffjpeg", "image/jpeg"),
        ("scan.webp", b"RIFF1234WEBPdata", "image/webp"),
        ("terms.pdf", b"%PDF-1.7", "application/pdf"),
    ],
)
def test_validate_attachment_supports_each_allowed_signature(filename, content, content_type):
    metadata = feedback_service.validate_attachment(filename, content)

    assert metadata["content_type"] == content_type
    assert metadata["filename"] == filename
    assert metadata["size"] == len(content)


def test_validate_attachment_sanitizes_empty_and_long_filenames():
    empty_name = feedback_service.validate_attachment(
        "",
        b"%PDF-1.7",
    )
    long_name = feedback_service.validate_attachment(
        f'folder/{"a" * 130}.pdf',
        b"%PDF-1.7",
    )

    assert empty_name["filename"] == "attachment"
    assert long_name["filename"] == "a" * 120
