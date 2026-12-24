"""Turn strongly coloured paper white, before notes are read.

HOMR looks for a sheet of paper on a desk and wipes whatever lies beside it. On blue or pink copies
it can take part of the page itself for the desk, and that music is lost. On white paper it doesn't.
"""

# How strong the paper's colour must be, 0 (grey or white) to 1. Lamp light on white paper stays below.
MIN_TINT = 0.25
# Share of the page that must have that colour. A photo with a lot of desk around the paper has less.
MIN_SHARE = 0.6
# How far each colour may be from the paper's own and still count as paper.
NEAR = 40


def whiten_paper(page):
    """Return the page with white paper, or None when the paper isn't strongly coloured."""
    import numpy as np

    small = page[::8, ::8].reshape(-1, 3)
    paper = np.median(small, axis=0)
    if paper.max() < 100 or (paper.max() - paper.min()) / paper.max() < MIN_TINT:
        return None
    if (np.abs(small - paper).max(axis=1) <= NEAR).mean() < MIN_SHARE:
        return None
    # Black stays black. The colour channel that shows the paper brightest has the cleanest ink.
    best = int(paper.argmax())
    gray = np.clip(page[:, :, best] * (250.0 / paper[best]), 0, 255).astype(np.uint8)
    return np.repeat(gray[:, :, None], 3, axis=2)


def keep_coloured_pages(homr, pdf_utils):
    """Stop HOMR from cutting into coloured pages, both when it draws a PDF page and when it reads one.

    The drawn page keeps its colour, so the teacher still sees the page as it was scanned.
    """
    crop_drawn, crop_read = pdf_utils.autocrop, homr.autocrop_with_offset

    def drawn(page):
        return crop_drawn(page) if whiten_paper(page) is None else page

    def read(page):
        white = whiten_paper(page)
        return crop_read(page if white is None else white)

    pdf_utils.autocrop, homr.autocrop_with_offset = drawn, read
