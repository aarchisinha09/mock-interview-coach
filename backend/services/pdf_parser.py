"""
Extracts plain text from an uploaded PDF resume using pypdf.
"""

import io
from pypdf import PdfReader

MAX_EXTRACTED_CHARS = 15000


def extract_text_from_pdf(file_bytes: bytes) -> str:
    """
    Read a PDF from raw bytes and return its extracted plain text.
    Raises ValueError if the PDF is corrupted or has no selectable text.
    """
    try:
        reader = PdfReader(io.BytesIO(file_bytes))
    except Exception as exc:
        raise ValueError("Could not read this PDF file. Please upload a valid PDF.") from exc

    pages_text: list[str] = []
    for page in reader.pages:
        page_text = page.extract_text() or ""
        if page_text.strip():
            pages_text.append(page_text.strip())

    full_text = "\n\n".join(pages_text).strip()

    if not full_text:
        raise ValueError(
            "No readable text was found in this PDF. "
            "If it is a scanned image, please upload a text-based PDF."
        )

    # Trim extremely long PDFs so AI prompts stay fast and focused
    return full_text[:MAX_EXTRACTED_CHARS]
